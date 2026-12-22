/** Shapes returned by KAMBUS_BACKEND (main.py). Only the fields the app reads. */
export type TripType = 'morning' | 'evening';
export type Role = 'student' | 'parent' | 'driver' | 'admin' | 'super_admin';

export interface LoginResponse {
  access_token: string;
  role: Role;
  user_id: number;
  driver?: { needs_trust_prompt?: boolean } | null;
}

export interface Campus {
  id: number;
  name: string;
  slug: string;
  campus_type: string;
  plan_tier?: string;
  is_active?: boolean;
  logo_url?: string | null;
}

export interface Entitlements {
  plan_tier: string;
  features: string[];
  campus_name?: string;
}

export interface LiveLocation {
  latitude: number | null;
  longitude: number | null;
  speed: number | null;
  timestamp: string | null;
}

export interface BusLocation extends LiveLocation {
  bus_id: number;
  trip_id: number | null;
  is_active?: boolean;
  active_trip?: boolean;
  trip_status?: string;
  is_waiting?: boolean;
  wait_remaining_seconds?: number | null;
  wait_stop_id?: number | null;
  wait_stop_name?: string | null;
}

export interface MyBus {
  bus_id: number;
  bus_number: string;
  gender_restriction: string | null;
  route_name: string | null;
  driver_name: string | null;
  driver_phone: string | null;
  active_trip: boolean;
  trip_type: TripType | null;
  alternative_bus: boolean;
  original_bus_number?: string | null;
  stop_passed: boolean;
  location: LiveLocation | null;
}

export interface MyStop {
  stop_id: number;
  stop_name: string;
  latitude: number;
  longitude: number;
  is_temporary?: boolean;
  temporary_end_date?: string | null;
}

export interface RouteStop {
  stop_id: number;
  name: string;
  latitude: number;
  longitude: number;
  morning_latitude?: number | null;
  morning_longitude?: number | null;
  evening_latitude?: number | null;
  evening_longitude?: number | null;
  stop_order: number;
}

export interface College {
  latitude: number;
  longitude: number;
  name: string;
}

export interface MyRoute {
  bus_id: number;
  college_location: College;
  stops: RouteStop[];
  active_polyline: [number, number][] | null;
  is_evening: boolean;
}

export interface BusRoute {
  bus_id: number;
  bus_number: string;
  route_name: string | null;
  gender_restriction: string | null;
  stops: RouteStop[];
}

export interface TravelStatus {
  status: 'travelling' | 'not_travelling';
  start_date?: string | null;
  end_date?: string | null;
  can_revoke: boolean;
}

export interface Allotment {
  active: boolean;
  alternative_bus_number?: string;
  stop_id?: number;
  stop_name?: string;
}

export interface WaitStatus {
  request_id?: number;
  status: string | null;
  minutes?: number;
  stop_name?: string | null;
  boarding_confirmed?: boolean;
  auto_accept_at?: string | null;
  wait_until?: string | null;
}

export interface WaitEligibility {
  eligible: boolean;
  reason: string | null;
  eta_minutes?: number;
  max_minutes?: number;
}

export interface AppNotification {
  id: number;
  title: string;
  message: string;
  type: string;
  is_read: boolean | number;
  created_at: string;
  payload: Record<string, unknown> | string | null;
}

export interface StudentProfile {
  student_id: number;
  name: string;
  email: string | null;
  phone: string | null;
  roll_number: string;
  gender: string | null;
  department: string | null;
  bus_number: string | null;
  stop_name: string | null;
  route_name: string | null;
}

export interface Child {
  student_id: number;
  name: string;
  roll_number: string;
  relationship_type: string | null;
  stop_id: number | null;
  stop_name: string | null;
  stop_latitude: number | null;
  stop_longitude: number | null;
  is_travelling_today: boolean;
  bus_status: MyBus | null;
  live_status: string;
  live_status_label: string;
  boarding_scan: { formatted_time: string; bus_number: string } | null;
  drop_scan: { formatted_time: string; bus_number: string } | null;
}

export interface DriverStop extends RouteStop {
  student_count: number;
  is_extra_pickup?: boolean;
  source_bus_number?: string | null;
  passed?: boolean;
  students?: { student_id: number; name: string; roll_number: string; is_reallocated?: boolean }[];
}

export interface DriverRoute {
  bus_id: number;
  bus_number: string;
  trip_type: TripType | null;
  total_students_today: number;
  extra_pickups_count: number;
  extra_pickups: { student_id: number; student_name: string; stop_name: string; source_bus_number: string | null }[];
  college_location: College;
  stops: DriverStop[];
  active_polyline: [number, number][] | null;
}

export interface DriverBus {
  driver_name: string;
  driver_code: string;
  bus_id: number;
  bus_number: string;
  route_name: string | null;
}

export interface DriverTrip {
  active: boolean;
  trip_id: number | null;
  bus_id: number | null;
  trip_type: TripType | null;
  started_at: string | null;
}

export interface WaitGroup {
  stop_id: number;
  stop_name: string | null;
  student_count: number;
  minutes: number;
  status: 'pending' | 'accepted' | 'waiting';
  auto_accept_at?: string | null;
  wait_until?: string | null;
  students: { request_id: number; roll_number: string }[];
}

export interface ScanResult {
  valid: boolean;
  student_name: string;
  roll_number: string;
  department: string | null;
  stop_name: string | null;
  bus_number: string | null;
  status: string;
  direction: string;
  message: string;
}
