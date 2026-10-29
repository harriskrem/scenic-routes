"""Validate suggested and outer-neighborhood walks against prepared city data."""

import argparse
import json
import resource
import time

from .cities import CITIES, city_config, data_directory
from .datasets import load_dataset

OUTER_WALKS = {
    "athens": [],
    "luxembourg": [
        ("Glacis → Parc Tony Neuman", (49.6186, 6.1234), (49.6278, 6.1161)),
        ("Beggen → Dommeldange", (49.6460, 6.1330), (49.6320, 6.1360)),
    ],
    "amsterdam": [
        ("Sloterplas → Sloterpark", (52.3650, 4.8170), (52.3740, 4.8150)),
        ("Amsterdam Noord → Noorderpark", (52.3990, 4.9310), (52.3950, 4.9190)),
        ("Weesp station → old town", (52.3105, 5.0437), (52.3066, 5.0413)),
    ],
}


def examples_for(city_id):
    return [(" → ".join(example["names"]), tuple(reversed(example["a"])), tuple(reversed(example["b"])))
            for example in city_config(city_id)["examples"]]


def validate(city_id="athens"):
    started = time.perf_counter()
    router, manifest = load_dataset(city_id)
    if router is None:
        raise SystemExit(f"Build the {city_config(city_id)['name']} dataset first.")
    load_seconds = time.perf_counter() - started
    report, features = [], []
    for name, start, end in examples_for(city_id) + OUTER_WALKS[city_id]:
        began = time.perf_counter()
        result = router.route(start, end, 1.3)
        cold_ms = (time.perf_counter() - began) * 1000
        began = time.perf_counter()
        router.route(start, end, 1.3)
        warm_ms = (time.perf_counter() - began) * 1000
        fastest, scenic = result["fastest"], result["scenic"]
        assert scenic["length_m"] <= fastest["length_m"] * 1.3 + 1e-8
        assert scenic["mean_niceness"] >= fastest["mean_niceness"] - 1e-8
        assert all(-180 <= lon <= 180 and -90 <= lat <= 90 for lon, lat in scenic["geometry"]["coordinates"])
        report.append({"name": name, "shortest_m": round(fastest["length_m"]), "scenic_m": round(scenic["length_m"]),
            "ratio": round(result["distance_ratio"], 3), "shortest_score": round(fastest["mean_niceness"], 3),
            "scenic_score": round(scenic["mean_niceness"], 3), "first_query_ms": round(cold_ms, 1),
            "cached_query_ms": round(warm_ms, 1), "streets": scenic["streets"],
            "places": [poi["name"] for poi in scenic["pois"]], "warnings": scenic["warnings"], "snapped": result["snapped"]})
        for kind in ("fastest", "scenic"):
            features.append({"type": "Feature", "properties": {"name": name, "kind": kind}, "geometry": result[kind]["geometry"]})
    # ru_maxrss is bytes on macOS and KiB on Linux.
    import sys
    peak_mb = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / (1024 ** 2 if sys.platform == "darwin" else 1024)
    output = {"city": city_id, "dataset": manifest["fingerprint"], "load_seconds": round(load_seconds, 2),
              "process_peak_mb": round(peak_mb, 1), "nodes": manifest["nodes"], "edges": manifest["edges"], "routes": report}
    directory = data_directory(city_id)
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "validation.json").write_text(json.dumps(output, ensure_ascii=False, indent=2))
    (directory / "validation.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": features}))
    print(json.dumps(output, ensure_ascii=False, indent=2))
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--city", choices=list(CITIES), default="athens")
    parser.add_argument("--all", action="store_true")
    args = parser.parse_args()
    for city in CITIES if args.all else [args.city]:
        validate(city)
