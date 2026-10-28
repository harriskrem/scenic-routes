import pytest

from scenic.api import load_dataset
from scenic.config import DATA_DIR
from scenic.validate_athens import EXAMPLES

pytestmark = [pytest.mark.athens, pytest.mark.skipif(not (DATA_DIR / 'manifest.json').exists(), reason='Run the Athens data build first')]


@pytest.fixture(scope='module')
def athens():
    return load_dataset()[0]


@pytest.mark.parametrize('name,start,end', EXAMPLES)
def test_real_walks_respect_cap_and_improve_or_equal(athens, name, start, end):
    result = athens.route(start, end, 1.3)
    assert result['scenic']['length_m'] <= result['fastest']['length_m'] * 1.3 + 1e-8
    assert result['scenic']['mean_niceness'] >= result['fastest']['mean_niceness'] - 1e-8
    assert result['scenic']['geometry']['coordinates']
