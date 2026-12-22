import { AppState } from 'react-native';
import { WS_BASE } from '../config';

type Listener = (event: { type: string } & Record<string, unknown>) => void;
const PING_MS = 25_000;

/**
 * The /ws/notifications socket. It logs in with its first frame, so the token
 * never appears in a URL. It reconnects with back-off, and rests while the app
 * is in the background (push notifications cover that time).
 */
export class LiveSocket {
  private socket: WebSocket | null = null;
  private retryMs = 4000;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private ping: ReturnType<typeof setInterval> | null = null;
  private stopped = false;
  private subscription: { remove(): void } | null = null;

  constructor(private token: string, private listener: Listener) {}

  start() {
    this.subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') this.connect();
      else if (state === 'background') this.close();
    });
    this.connect();
  }

  stop() {
    this.stopped = true;
    this.subscription?.remove();
    this.close();
  }

  private close() {
    if (this.retry) clearTimeout(this.retry);
    if (this.ping) clearInterval(this.ping);
    this.retry = this.ping = null;
    const s = this.socket;
    this.socket = null;
    s?.close();
  }

  private connect() {
    if (this.stopped || this.socket) return;
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    const s = new WebSocket(`${WS_BASE}/ws/notifications`);
    this.socket = s;
    s.onopen = () => {
      s.send(JSON.stringify({ type: 'auth', token: this.token }));
      this.ping = setInterval(() => s.readyState === WebSocket.OPEN && s.send('ping'), PING_MS);
    };
    s.onmessage = ({ data }) => {
      if (this.socket !== s || data === 'pong') return;
      this.retryMs = 4000;
      try {
        const event = JSON.parse(String(data));
        if (event && typeof event.type === 'string') this.listener(event);
      } catch {
        // Not JSON: nothing we understand.
      }
    };
    s.onclose = () => {
      if (this.socket !== s) return;
      this.close();
      if (this.stopped) return;
      this.retry = setTimeout(() => this.connect(), this.retryMs);
      this.retryMs = Math.min(this.retryMs * 2, 60_000);
    };
  }
}
