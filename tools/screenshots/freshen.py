"""Add fresh bus GPS points so the live trips look live (run before each capture)."""
import sqlite3, sys
from datetime import datetime, timedelta
c = sqlite3.connect(sys.argv[1])
now = datetime.utcnow()
for trip_id, bus_id, campus, pts in [(1, 1, 1, [(18.0110, 79.5560), (18.0145, 79.5541), (18.0180, 79.5522)]),
                                     (2, 4, 2, [(17.982, 79.507), (17.985, 79.510)])]:
    for k, (la, lo) in enumerate(pts):
        c.execute("insert into bus_locations (campus_id,bus_id,trip_id,latitude,longitude,speed,timestamp) values (?,?,?,?,?,?,?)",
                  (campus, bus_id, trip_id, la, lo, 26, (now - timedelta(seconds=10 * (len(pts) - k))).strftime('%Y-%m-%d %H:%M:%S.%f')))
c.commit()
