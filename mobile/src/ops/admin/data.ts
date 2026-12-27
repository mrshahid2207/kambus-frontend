import { fetchList } from './crud';
import { busLabel } from '../../lib/format';

export interface Bus {
  bus_id: number; bus_number: string; registration_number: string | null; status: string; is_active: boolean; gender_restriction: string | null;
  route_id: number | null; route_name: string | null; driver_id: number | null; driver_name: string | null; driver_phone: string | null;
  student_count: number; reallocated_student_count: number; travelling_today_count: number; has_active_trip: boolean; trip_type: string | null;
  latest_location: { latitude: number; longitude: number; speed: number | null; timestamp?: string } | null;
}
export interface Driver {
  driver_id: number; name: string; phone: string; driver_code: string; license_number: string | null; is_active: boolean; bus_number: string | null; route_name: string | null; complaints_count: number;
}
export interface Student {
  student_id: number; name: string; phone: string | null; email?: string | null; roll_number: string; gender: string | null; department: string | null; is_active: boolean;
  bus_id: number | null; bus_number: string | null; stop_id: number | null; stop_name: string | null; bus_route_id: number | null;
  is_reallocated: boolean; source_bus_number: string | null; travelling_today: boolean;
}
export interface RouteRow { route_id: number; name: string; description: string | null; student_count: number; stops: { stop_id: number; name: string; latitude: number; longitude: number; stop_order: number }[]; buses: { bus_id: number; bus_number: string }[] }
export interface StopRow { stop_id: number; route_id: number; route_name: string | null; name: string; latitude: number; longitude: number; evening_latitude: number | null; evening_longitude: number | null; stop_order: number; is_active: boolean; student_count: number }

// Stable functions: the list screens reload whenever the loader changes.
export const loadBuses = () => fetchList<Bus>('/admin/buses', 'buses', { status: 'all' });
export const loadDrivers = () => fetchList<Driver>('/admin/drivers', 'drivers', { status: 'all' });
export const loadStudents = () => fetchList<Student>('/admin/students', 'students');
export const loadRoutes = () => fetchList<RouteRow>('/admin/routes', 'routes');
export const loadStops = () => fetchList<StopRow>('/admin/stops', 'stops', { status: 'all' });

export const busOption = (b: Bus) => ({ value: b.bus_id, label: busLabel(b.bus_number), detail: [b.route_name, b.is_active ? '' : 'Inactive'].filter(Boolean).join(' · ') });
export const driverOption = (d: Driver) => ({ value: d.driver_id, label: d.name, detail: d.driver_code });
export const routeOption = (r: RouteRow) => ({ value: r.route_id, label: r.name });
export const studentOption = (s: Student) => ({ value: s.student_id, label: s.name, detail: s.roll_number });
