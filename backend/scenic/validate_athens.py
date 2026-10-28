"""Run real-data examples and save reproducible measurements and route geometry."""

import json
import time

from .api import load_dataset
from .config import DATA_DIR

EXAMPLES = [
    ("Thiseio → Acropolis Museum", (37.9767, 23.7206), (37.9685, 23.7286)),
    ("Syntagma → Panathenaic Stadium", (37.9755, 23.7348), (37.9683, 23.7411)),
    ("Omonia → Acropolis Museum", (37.9841, 23.7280), (37.9685, 23.7286)),
    ("Syntagma → Gazi / Technopolis", (37.9755, 23.7348), (37.9785, 23.7130)),
    ("Kolonaki Square → Monastiraki", (37.9772, 23.7413), (37.9760, 23.7256)),
]


def validate():
    router, manifest = load_dataset()
    if router is None:
        raise SystemExit("Build the Athens dataset first.")
    report = []
    features = []
    for name, start, end in EXAMPLES:
        began = time.perf_counter()
        result = router.route(start, end, 1.3)
        cold_ms = (time.perf_counter() - began) * 1000
        began = time.perf_counter()
        router.route(start, end, 1.3)
        warm_ms = (time.perf_counter() - began) * 1000
        fastest, scenic = result['fastest'], result['scenic']
        assert scenic['length_m'] <= fastest['length_m'] * 1.3 + 1e-8
        assert scenic['mean_niceness'] >= fastest['mean_niceness'] - 1e-8
        report.append({'name': name, 'shortest_m': round(fastest['length_m']), 'scenic_m': round(scenic['length_m']),
                       'ratio': round(result['distance_ratio'], 3), 'shortest_score': round(fastest['mean_niceness'], 3),
                       'scenic_score': round(scenic['mean_niceness'], 3), 'first_query_ms': round(cold_ms, 1),
                       'cached_query_ms': round(warm_ms, 1), 'streets': scenic['streets'],
                       'places': [p['name'] for p in scenic['pois']], 'warnings': scenic['warnings']})
        for kind in ('fastest', 'scenic'):
            features.append({'type': 'Feature', 'properties': {'name': name, 'kind': kind}, 'geometry': result[kind]['geometry']})
    (DATA_DIR / 'validation.json').write_text(json.dumps({'dataset': manifest['fingerprint'], 'routes': report}, ensure_ascii=False, indent=2))
    (DATA_DIR / 'validation.geojson').write_text(json.dumps({'type': 'FeatureCollection', 'features': features}))
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    validate()
