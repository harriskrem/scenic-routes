import pytest

from scenic.cities import read_manifest
from scenic.datasets import load_dataset
from scenic.validate_city import OUTER_WALKS, examples_for


@pytest.fixture(scope='module', params=['luxembourg', 'amsterdam'])
def city_dataset(request):
    if read_manifest(request.param) is None:
        pytest.skip(f'Build the {request.param} dataset first')
    router, manifest = load_dataset(request.param)
    yield request.param, router, manifest


def test_real_city_examples_and_outer_neighborhoods(city_dataset):
    city_id, router, manifest = city_dataset
    assert manifest['crs'] == str(router.graph.graph['crs'])
    for _, start, end in examples_for(city_id) + OUTER_WALKS[city_id]:
        result = router.route(start, end, 1.3)
        assert result['scenic']['length_m'] <= result['fastest']['length_m'] * 1.3 + 1e-8
        assert result['scenic']['mean_niceness'] >= result['fastest']['mean_niceness'] - 1e-8
        for endpoint in result['snapped'].values():
            assert endpoint['distance_m'] <= 200
