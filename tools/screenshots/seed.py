"""Seed a local KAMBUS database with demo data for screenshots.

Run by start-backend.sh, which sets KAMBUS_BACKEND_DIR, DATABASE_URL and JWT_SECRET.
Every account's password is pass123.
"""
import os, sys
from datetime import datetime, timedelta
sys.path.insert(0, os.environ["KAMBUS_BACKEND_DIR"])
os.environ.setdefault("JWT_SECRET", "local-visual-review-secret-0123456789abcdef")
import auth
from database import engine, SessionLocal, Base
from login_identity import issue_login_id
from models import *  # noqa

Base.metadata.create_all(engine)
db = SessionLocal()
pw = auth.hash_password("pass123")
now = datetime.utcnow()

c1 = Campus(id=1, name="KITS Warangal", slug="kitsw", campus_type="college", plan_tier="premium")
c2 = Campus(id=2, name="Delhi Public School", slug="dps", campus_type="school", plan_tier="premium")
db.add_all([c1, c2]); db.commit()

def user(campus, name, phone, role, ident=None, email=None):
    u = User(campus_id=campus, name=name, phone=phone, password_hash=pw, role=role, email=email, is_verified=1)
    issue_login_id(db, u, ident)
    db.add(u); db.flush()
    return u

admin = user(1, "Priya Sharma", "9000000001", "admin")
print("admin login_id:", admin.login_id)

# Routes and stops around Hanamkonda / Warangal heading to KITSW (18.0541, 79.5356)
def route(campus, name, pts):
    r = Route(campus_id=campus, name=name, description=f"{pts[0][0]} to campus")
    db.add(r); db.flush()
    stops = []
    for i, (n, la, lo) in enumerate(pts, 1):
        s = Stop(campus_id=campus, route_id=r.id, name=n, latitude=la, longitude=lo, stop_order=i)
        db.add(s); stops.append(s)
    db.flush()
    return r, stops

r1, s1 = route(1, "Hanamkonda – KITSW", [
    ("Hanamkonda Bus Stand", 18.0072, 79.5584), ("Ashok Nagar", 18.0145, 79.5541),
    ("Kazipet Junction", 17.9784, 79.5005), ("Subedari", 18.0221, 79.5502),
    ("Nakkalagutta", 18.0296, 79.5470), ("Bheemaram", 18.0423, 79.5402)])
r2, s2 = route(1, "Warangal Fort – KITSW", [
    ("Warangal Fort", 17.9575, 79.6129), ("Mattewada", 17.9739, 79.5966),
    ("Warangal Railway Station", 17.9690, 79.5946), ("MGM Hospital", 17.9883, 79.5797)])

def driver(campus, name, phone, code):
    u = user(campus, name, phone, "driver", code)
    d = Driver(campus_id=campus, user_id=u.id, driver_code=code, license_number="TS0320190012345")
    db.add(d); db.flush()
    return u, d

du1, d1 = driver(1, "Ramesh Kumar", "9000000011", "DRV101")
du2, d2 = driver(1, "Suresh Reddy", "9000000012", "DRV102")
du3, d3 = driver(1, "Mahesh Goud", "9000000013", "DRV103")
print("driver login:", du1.login_id, d1.driver_code)

b1 = Bus(campus_id=1, bus_number="12", route_id=r1.id, driver_id=d1.id, registration_number="TS 03 UA 4512", capacity=40)
b2 = Bus(campus_id=1, bus_number="7", route_id=r2.id, driver_id=d2.id, registration_number="TS 03 UB 0907", capacity=40, gender_restriction="girls_only")
b3 = Bus(campus_id=1, bus_number="21", route_id=None, driver_id=d3.id, registration_number="TS 03 UC 2121", capacity=50)
db.add_all([b1, b2, b3]); db.flush()

names = ["Aarav Patel", "Ananya Rao", "Vikram Singh", "Sneha Reddy", "Karthik Nair", "Divya Menon",
         "Rahul Verma", "Meera Iyer", "Arjun Das", "Pooja Gupta", "Sai Teja", "Lakshmi Prasanna",
         "Harsha Vardhan", "Nikhil Chowdary"]
students = []
for i, n in enumerate(names):
    roll = f"B24CS{71 + i:03d}"
    u = user(1, n, f"98480{i:05d}", "student", roll, email=f"{roll.lower()}@kitsw.ac.in")
    bus, stops = (b1, s1) if i < 10 else (b2, s2)
    st = Student(campus_id=1, user_id=u.id, roll_number=roll, gender="female" if i % 2 else "male",
                 department="CSE", bus_id=bus.id, stop_id=stops[i % len(stops)].id)
    db.add(st); db.flush(); students.append((u, st))
# one unassigned student (needs stop selection)
u = user(1, "Fresh Student", "9848099999", "student", "B24CS200", email="b24cs200@kitsw.ac.in")
db.add(Student(campus_id=1, user_id=u.id, roll_number="B24CS200", gender="male", department="ECE")); db.flush()
print("student login:", students[0][0].login_id, "pass123  (stop:", s1[0].name, ")")

# Active morning trip on bus 12, bus between stop 3 and 4
t1 = Trip(campus_id=1, bus_id=b1.id, driver_id=d1.id, route_id=r1.id, status="active", trip_type="morning",
          started_at=now - timedelta(minutes=18))
db.add(t1); db.flush()
for k, (la, lo) in enumerate([(18.0072, 79.5584), (18.0110, 79.5560), (18.0145, 79.5541), (18.0180, 79.5522)]):
    db.add(BusLocation(campus_id=1, bus_id=b1.id, trip_id=t1.id, latitude=la, longitude=lo, speed=28,
                       timestamp=now - timedelta(seconds=40 * (4 - k))))

# Notifications for the first student
su = students[0][0]
for k, (title, msg, typ) in enumerate([
        ("Bus 12 has started", "Your bus left Hanamkonda Bus Stand at 7:42 AM.", "trip_started"),
        ("Holiday notice", "No bus service on Friday for Sankranti.", "announcement"),
        ("Bus arriving soon", "Bus 12 is about 4 minutes from Ashok Nagar.", "eta")]):
    db.add(Notification(campus_id=1, user_id=su.id, title=title, message=msg, type=typ, is_read=1 if k == 1 else 0,
                        related_bus_id=b1.id, created_at=now - timedelta(minutes=5 + 60 * k)))

# Complaint and admin message
db.add(DriverComplaint(campus_id=1, student_id=students[2][1].id, driver_id=d1.id, bus_id=b1.id,
                       category="rash_driving", description="Bus was driven very fast near Kazipet.",
                       status="pending")) if hasattr(DriverComplaint, "category") else None
db.add(AdminMessage(campus_id=1, student_id=students[1][1].id, category="general",
                    message="Can I change my stop to Subedari from next week?"))

# School campus: parent with two children, one on an active trip
pa_r, pa_stops = route(2, "Kazipet – DPS", [("Kazipet Church", 17.9760, 79.5020), ("Fathima Nagar", 17.9900, 79.5150),
                                           ("Hunter Road", 18.0000, 79.5450), ("DPS Gate", 18.0100, 79.5600)])
pdu, pd = driver(2, "Venkat Rao", "9000000021", "DRV201")
pb = Bus(campus_id=2, bus_number="3", route_id=pa_r.id, driver_id=pd.id, registration_number="TS 03 UD 0303", capacity=35)
db.add(pb); db.flush()
kids = []
for n, roll, sidx in [("Aditi Kulkarni", "DPS5A014", 1), ("Rohan Kulkarni", "DPS2B007", 1)]:
    ku = user(2, n, "97000" + roll[-5:].replace("A", "1").replace("B", "2"), "student", roll)
    ks = Student(campus_id=2, user_id=ku.id, roll_number=roll, bus_id=pb.id, stop_id=pa_stops[sidx].id)
    db.add(ks); db.flush(); kids.append(ks)
parent = Parent(campus_id=2, login_id="p-kulkarni", password_hash=pw, name="Sunita Kulkarni", phone="9700000099")
db.add(parent); db.flush()
for ks in kids:
    db.add(ParentChildLink(parent_id=parent.id, student_id=ks.id, relationship_type="mother"))
pt = Trip(campus_id=2, bus_id=pb.id, driver_id=pd.id, route_id=pa_r.id, status="active", trip_type="morning",
          started_at=now - timedelta(minutes=10))
db.add(pt); db.flush()
db.add(BusLocation(campus_id=2, bus_id=pb.id, trip_id=pt.id, latitude=17.985, longitude=79.510, speed=22,
                   timestamp=now - timedelta(seconds=20)))
db.add(BusEntryLog(campus_id=2, bus_id=pb.id, trip_id=pt.id, student_id=kids[0].id, direction="boarding",
                   scan_type="boarding_scan", entry_time=now - timedelta(minutes=6), latitude=17.99, longitude=79.515))
print("parent login: 9700000099 / pass123")
db.commit()
print("seeded")
