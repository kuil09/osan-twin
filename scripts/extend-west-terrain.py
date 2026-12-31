"""Extend the 60 m display grid to cover all of Sema-dong.

Pass the two local Copernicus GLO-30 DSM COG GeoTIFFs N37 E126, N37 E127.
Requires numpy and rasterio. This updates only the map, not the flood model.
Source and licence: https://registry.opendata.aws/copernicus-dem/
"""
import json
import sys
from pathlib import Path
import numpy as np
import rasterio

ROOT = Path(__file__).resolve().parents[1] / "data"
BASE = {"west":127.004722,"south":37.104722,"east":127.125,"north":37.210278}
WIDTH, HEIGHT, ADD = 217, 190, 26


def build(left_path, right_path):
    path = ROOT / "terrain.json"
    grid = json.loads(path.read_text())
    # Original display uses every second DSM post starting at (17,2843).
    # Use the identical sampling origin in both adjacent georeferenced tiles.
    with rasterio.open(left_path) as left, rasterio.open(right_path) as right:
        for tile, meridian in [(left,126), (right,127)]:
            assert tile.crs.to_epsg()==4326 and tile.shape==(3600,3600)
            assert np.allclose(tile.xy(0,0),[meridian,38],atol=1e-7,rtol=0)
        x = 17 + np.arange(-ADD, WIDTH)*2
        def sample(tile, indices):
            return tile.read(1)[2843:2843+2*HEIGHT:2, indices]
        values = np.hstack((sample(left,x[x<0]+3600),sample(right,x[x>=0])))
    assert values.shape == (HEIGHT,WIDTH+ADD) and np.isfinite(values).all()
    dm = np.rint(values*10).astype(int)
    old = np.array(grid['values_dm']).reshape(HEIGHT,-1)
    assert np.array_equal(dm[:,-WIDTH:],old[:,-WIDTH:]), "Existing elevation mismatch"
    b = dict(BASE)
    # Preserve every legacy sample location as well as the camera origin.
    b["originLon"] = (BASE["east"]+BASE["west"])/2
    b["west"] -= ADD * (BASE["east"]-BASE["west"])/(WIDTH-1)
    stats = dict(zip(["min","p10","median","p90","max"],np.percentile(values,[0,10,50,90,100])))
    stats["mean"] = values.mean()
    grid.update(cols=WIDTH+ADD,bounds=b,values_dm=dm.ravel().tolist(),
                elevation_stats_m={k:round(float(v),2) for k,v in stats.items()},
                tiles=["Copernicus_DSM_COG_10_N37_00_E126_00_DEM",
                       "Copernicus_DSM_COG_10_N37_00_E127_00_DEM"])
    path.write_text(json.dumps(grid,ensure_ascii=False,separators=(",",":")))
    print("Unchanged cells",WIDTH*HEIGHT,"additional cells",ADD*HEIGHT,"west",b["west"])

if __name__ == "__main__":
    build(*sys.argv[1:])
