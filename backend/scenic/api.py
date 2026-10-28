"""Single-process local app: API and static frontend on the same origin."""

import json
import logging
from contextlib import asynccontextmanager

import httpx
import osmnx as ox
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles

from .config import BBOX, DATA_DIR, ROOT
from .geocoding import Geocoder
from .routing import RouteError, Router


def load_dataset():
    path = DATA_DIR / "manifest.json"
    if not path.exists():
        return None, None
    manifest = json.loads(path.read_text())
    if tuple(manifest["bbox"]) != BBOX:
        raise RuntimeError("Cached area differs from SCENIC_BBOX. Rebuild the data.")
    graph = ox.load_graphml(DATA_DIR / manifest["graph"], edge_dtypes={"niceness": float,
        **{f"feature_{key}": float for key in ("green", "culture", "quiet", "street", "archaeology", "square")}})
    return Router(graph), manifest


def create_app(router=None, manifest=None):
    @asynccontextmanager
    async def lifespan(app):
        if app.state.router is None:
            try:
                app.state.router, app.state.manifest = load_dataset()
            except (OSError, ValueError, RuntimeError, KeyError):
                logging.exception("Could not load cached Athens dataset")
        yield
        app.state.geocoder.close()

    app = FastAPI(title="Scenic Routes · Athens", version="0.1.0", lifespan=lifespan)
    app.state.router = router
    app.state.manifest = manifest
    app.state.geocoder = Geocoder()
    app.add_middleware(GZipMiddleware, minimum_size=1000)
    app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"], allow_methods=["GET"])

    def ready(request):
        if request.app.state.router is None:
            raise HTTPException(503, "The Athens walking data is not ready. Build the dataset, then restart the app.")
        return request.app.state.router

    @app.get("/api/health")
    def health(request: Request):
        meta = request.app.state.manifest
        return {"status": "ready" if request.app.state.router is not None else "data_missing", "bbox": BBOX,
                "built_at": meta.get("built_at") if meta else None}

    @app.get("/api/route")
    def route(request: Request, from_: str = Query(alias="from"), to: str = Query(), detour: float = Query(1.3, ge=1, le=2)):
        engine = ready(request)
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
    def heatmap(request: Request):
        ready(request)
        if request.app.state.manifest is None:
            raise HTTPException(503, "The street heatmap is not available.")
        return FileResponse(DATA_DIR / request.app.state.manifest["heatmap"], media_type="application/geo+json",
                            headers={"Cache-Control": "public, max-age=3600"})

    @app.get("/api/search")
    def search(request: Request, q: str = Query(min_length=3, max_length=120)):
        try:
            return {"results": request.app.state.geocoder.search(q)}
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        except (httpx.HTTPError, KeyError, TypeError) as exc:
            raise HTTPException(502, "Place search is unavailable. Try again later or select a point on the map.") from exc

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
