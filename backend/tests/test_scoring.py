import json

import geopandas as gpd
import pytest
from shapely.geometry import LineString, Point, box

from scenic.scoring import WEIGHTS, feature_indexes, is_restricted, parallel_exposure, score_edge


def index(records=()):
    return feature_indexes(gpd.GeoDataFrame(list(records), geometry='geometry') if records else gpd.GeoDataFrame({'geometry': []}))


def test_pedestrian_beats_arterial_and_scores_bounded():
    line = LineString([(0, 0), (100, 0)])
    pedestrian = score_edge({'highway': 'pedestrian'}, line, index())
    road = score_edge({'highway': ['primary', 'secondary']}, line, index())
    assert 0 <= road['niceness'] < pedestrian['niceness'] <= 1
    assert sum(WEIGHTS.values()) == pytest.approx(1)
    assert road['feature_quiet'] == 0


def test_green_culture_archaeology_and_english_names():
    line = LineString([(0, 0), (100, 0)])
    records = [
        {'geometry': box(0, -5, 100, 20), 'leisure': 'park', 'name': 'Κήπος', 'name:en': 'Garden', 'opening_hours': '08:00-18:00'},
        {'geometry': Point(50, 10), 'tourism': 'museum', 'name': 'Museum'},
        {'geometry': box(80, 10, 100, 40), 'historic': 'archaeological_site', 'name': 'Ruins'},
    ]
    scored = score_edge({'highway': 'footway'}, line, index(records))
    assert scored['niceness'] > score_edge({'highway': 'footway'}, line, index())['niceness']
    assert scored['feature_green'] == 1
    assert scored['feature_culture'] > 0
    assert scored['feature_archaeology'] > 0
    assert 'Garden' in {p['name'] for p in json.loads(scored['pois_json'])}
    assert any('08:00-18:00' in warning for warning in json.loads(scored['warnings_json']))


def test_parallel_traffic_but_not_crossing():
    road = LineString([(0, 0), (100, 0)])
    parallel = LineString([(0, 5), (100, 5)])
    perpendicular = LineString([(50, -50), (50, 50)])
    assert parallel_exposure(parallel, road) == pytest.approx(.8)
    assert parallel_exposure(perpendicular, road) == 0
    assert score_edge({'highway': 'footway'}, parallel, index([{'geometry': road, 'highway': 'primary'}]))['feature_quiet'] < .3


@pytest.mark.parametrize('tags,blocked', [({'access': 'private'}, True), ({'foot': 'no'}, True),
    ({'fee': 'yes', 'foot': 'yes'}, True), ({'access': 'no', 'foot': 'yes'}, False),
    ({'access': 'permissive'}, False), ({'access': ['yes', 'private']}, True), ({}, False)])
def test_access(tags, blocked):
    assert is_restricted(tags) == blocked


def test_restricted_area_keeps_boundary_sidewalk():
    indexes = index([{'geometry': box(0, 0, 100, 100), 'fee': 'yes'}])
    boundary = LineString([(0, 0), (100, 0)])
    inside = LineString([(0, 50), (100, 50)])
    assert not indexes['restrictions'].nearby(boundary, 0)
    assert indexes['restrictions'].nearby(inside, 0)


def test_minor_features_score_without_cluttering_places():
    records = [{'geometry': Point(10, 0), 'natural': 'tree', 'name': 'Date palm'},
               {'geometry': Point(20, 0), 'historic': 'ruins', 'name': 'Fragment'},
               {'geometry': box(-100, -100, 200, 200), 'historic': 'neighbourhood', 'name': 'Historic district'}]
    scored = score_edge({'highway': 'footway'}, LineString([(0, 0), (100, 0)]), index(records))
    assert scored['feature_green'] == 1
    assert scored['feature_culture'] == pytest.approx(1 / 3, abs=1e-5)
    assert json.loads(scored['pois_json']) == []
