/** Announcement templates, word for word from admin.js. Placeholders are filled in by the form. */
export interface Template { id: string; name: string; title: string; text: string; ask: ('bus' | 'route' | 'date' | 'time' | 'old_time' | 'new_time' | 'date_range' | 'old_stop' | 'new_stop')[] }
export const TEMPLATES: Template[] = [
  { id: 'CUSTOM', name: 'Write my own', title: '', text: '', ask: [] },
  { id: 'TEMPLATE_A', name: 'Bus start time', title: 'Bus Departure Schedule', text: "🚌 Bus {bus} is fueled up and rolling at {time} for {date_range}. Don't make it wait!", ask: ['bus', 'time', 'date_range'] },
  { id: 'TEMPLATE_C', name: 'Bus not available', title: 'Bus Service Unavailable', text: '😴 Bus {bus} is calling in sick on {date}. Sort your ride, legend.', ask: ['bus', 'date'] },
  { id: 'TEMPLATE_E', name: 'Time change', title: 'Schedule Timing Change', text: '⏰ Plans changed! Bus {bus} now rolls at {new_time} instead of {old_time}. Set that alarm, sleepyhead.', ask: ['bus', 'new_time', 'old_time'] },
  { id: 'TEMPLATE_F', name: 'Route change', title: 'Route Modification Notice', text: '🛣️ Route {route} said "new me" — road conditions forced a reroute. Peep the updated path before you dash out!', ask: ['route'] },
  { id: 'TEMPLATE_G', name: 'Stop moved', title: 'Stop Adjustment Notice', text: "📍 {old_stop} crew, plot twist — you're now boarding at {new_stop}. Update your GPS and your vibes.", ask: ['old_stop', 'new_stop'] },
  { id: 'TEMPLATE_H', name: 'Holiday', title: 'College Holiday — No Bus Service', text: '🎉 No buses, no problem — campus rides are off on {date}. Sleep in, you earned it.', ask: ['date'] },
];
export const fill = (text: string, values: Record<string, string>) => text.replace(/\{(\w+)\}/g, (whole, k: string) => values[k]?.trim() || whole);
export const busChangeText = (kind: 'TEMPLATE_B' | 'TEMPLATE_D', from: string, to: string, start: string, end: string) =>
  kind === 'TEMPLATE_B'
    ? { title: 'Student Bus Change', message: `🔄 Plot twist, Bus ${from} fam — you're riding Bus ${to} from ${start} to ${end}. Same squad, new chariot.` }
    : { title: 'Bus Replacement Notice', message: `🔁 Bus ${from} tagged out, Bus ${to} tagged in — ${start} to ${end}. Don't get on the wrong one!` };
