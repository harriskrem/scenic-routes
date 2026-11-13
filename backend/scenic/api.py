"""Single-process local app: API and static frontend on the same origin."""

from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, HTMLResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .config import ROOT
from .cities import CITIES, artifact_file, city_config, coverage_geometry, contains
from .datasets import DatasetStore, load_dataset
from shapely.geometry import mapping
from .geocoding import Geocoder
from .routing import RouteError


class AddressResult(BaseModel):
    name: str
    label: str
    coordinates: tuple[float, float]


class ReverseResponse(BaseModel):
    result: AddressResult | None


def create_app(router=None, manifest=None, store=None):
    @asynccontextmanager
    async def lifespan(app):
        yield
        app.state.geocoder.close()

    app = FastAPI(title="Scenic Routes", version="0.2.0", lifespan=lifespan)
    app.state.datasets = store or DatasetStore(loader=lambda city: load_dataset() if city == "athens" else load_dataset(city))
    if router is not None:
        app.state.datasets.cache["athens"] = (router, manifest)
    app.state.geocoder = Geocoder()
    app.add_middleware(GZipMiddleware, minimum_size=1000)
    app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"], allow_methods=["GET"])

    def selected(city):
        try:
            return city_config(city)
        except KeyError as exc:
            raise HTTPException(404, "That city is not supported.") from exc

    def ready(request, city):
        definition = selected(city)
        engine, _ = request.app.state.datasets.get(city)
        if engine is None:
            raise HTTPException(503, f"The {definition['name']} walking data is not ready. Build the dataset, then retry.")
        return engine

    @app.get("/api/cities")
    def cities(request: Request):
        results = []
        for city_id, definition in CITIES.items():
            meta = request.app.state.datasets.metadata(city_id)
            coverage = coverage_geometry(city_id, meta)
            results.append({**{key: value for key, value in definition.items() if key not in {"boundaryQuery", "boundaryByOsmId"}},
                "bbox": meta["bbox"] if meta else definition["bbox"],
                "coverage": mapping(coverage) if coverage is not None else None,
                "available": request.app.state.datasets.available(city_id),
                "built_at": meta.get("built_at") if meta else None})
        return {"cities": results}

    @app.get("/api/health")
    def health(request: Request, city: str = "athens"):
        definition = selected(city)
        meta = request.app.state.datasets.metadata(city)
        return {"city": city, "status": "ready" if request.app.state.datasets.available(city) else "data_missing",
                "bbox": meta["bbox"] if meta else definition["bbox"], "built_at": meta.get("built_at") if meta else None}

    @app.get("/api/route")
    def route(request: Request, from_: str = Query(alias="from"), to: str = Query(), detour: float = Query(1.3, ge=1, le=2), city: str = "athens"):
        engine = ready(request, city)
        def coordinate(value):
            try:
                pair = tuple(float(n.strip()) for n in value.split(","))
                if len(pair) != 2:
                    raise ValueError
                return pair
            except ValueError as exc:
                raise RouteError("Coordinates must be latitude,longitude.") from exc
        try:
            return engine.route(coordinate(from_), coordinate(to), detour)
        except RouteError as exc:
            raise HTTPException(422, str(exc)) from exc

    @app.get("/api/niceness.geojson")
    def heatmap(request: Request, city: str = "athens"):
        selected(city)
        meta = request.app.state.datasets.metadata(city)
        if not request.app.state.datasets.available(city) or meta is None:
            raise HTTPException(503, "The street heatmap is not available.")
        if meta.get("format") == "scenic-runtime-v1":
            return RedirectResponse(meta["heatmap_url"], status_code=307)
        path = artifact_file(city, meta, "heatmap")
        if not path.is_file():
            raise HTTPException(503, "The street heatmap is not available.")
        return FileResponse(path, media_type="application/geo+json",
                            headers={"Cache-Control": "public, max-age=3600"})

    @app.get("/api/search")
    def search(request: Request, q: str = Query(min_length=3, max_length=120), city: str = "athens"):
        definition = selected(city)
        if not request.app.state.datasets.available(city):
            raise HTTPException(503, f"The {definition['name']} walking data is not ready. Build the dataset, then retry.")
        meta = request.app.state.datasets.metadata(city)
        try:
            return {"results": request.app.state.geocoder.search(q, city, meta)}
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        except (httpx.HTTPError, KeyError, TypeError) as exc:
            raise HTTPException(502, "Place search is unavailable. Try again later or select a point on the map.") from exc

    @app.get("/api/reverse", response_model=ReverseResponse)
    def reverse(request: Request, lat: float = Query(ge=-90, le=90, allow_inf_nan=False),
                lon: float = Query(ge=-180, le=180, allow_inf_nan=False), city: str = "athens"):
        definition = selected(city)
        if not request.app.state.datasets.available(city):
            raise HTTPException(503, f"The {definition['name']} walking data is not ready. Build the dataset, then retry.")
        meta = request.app.state.datasets.metadata(city)
        coverage = coverage_geometry(city, meta)
        if coverage is None or not contains(coverage, lat, lon):
            raise HTTPException(422, "Choose a point inside the selected city coverage.")
        try:
            return {"result": request.app.state.geocoder.reverse(lat, lon, city, meta)}
        except (httpx.HTTPError, KeyError, TypeError, AttributeError, ValueError) as exc:
            raise HTTPException(502, "Address lookup is unavailable. Your selected point is still ready to use.") from exc

    frontend = ROOT / "dist"
    if (frontend / "index.html").is_file():
        app.mount("/", StaticFiles(directory=frontend, html=True), name="frontend")
    else:
        @app.get("/", response_class=HTMLResponse, status_code=503)
        def frontend_not_built():
            return ("<!doctype html><html lang='en'><title>Build Scenic Routes</title>"
                    "<h1>The frontend has not been built</h1>"
                    "<p>Run <code>npm ci &amp;&amp; npm run build</code> in the project folder, "
                    "then restart this server. For frontend development, run <code>npm run dev</code> "
                    "and open port 5173.</p></html>")
    return app


app = create_app()
