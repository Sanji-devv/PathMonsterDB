import os
import sys
import socket
import socketserver
import threading
import time
import webbrowser

if hasattr(sys.stdout, 'reconfigure'):
    try:
        sys.stdout.reconfigure(encoding='utf-8')
    except Exception:
        pass
if hasattr(sys.stderr, 'reconfigure'):
    try:
        sys.stderr.reconfigure(encoding='utf-8')
    except Exception:
        pass

from server.data_manager import BASE_DIR, load_monsters, load_spells
from server.http_handler import PathMonsterDBRequestHandler

PORT = int(os.environ.get("PORT", 8000))
skip_next = False
for idx_arg, arg in enumerate(sys.argv[1:], 1):
    if skip_next:
        skip_next = False
        continue
    if arg.startswith('--port='):
        try:
            PORT = int(arg.split('=', 1)[1])
        except ValueError:
            pass
    elif arg in ('--port', '-p') and idx_arg < len(sys.argv) - 1:
        try:
            PORT = int(sys.argv[idx_arg + 1])
            skip_next = True
        except ValueError:
            pass
    elif arg.isdigit():
        PORT = int(arg)

HTTP_SERVER = None


class AppServer(socketserver.ThreadingTCPServer):
    daemon_threads = True
    # On Windows SO_REUSEADDR lets a second server silently share a busy port;
    # without it the bind fails and the loop below moves to the next port.
    allow_reuse_address = os.name != 'nt'
    request_queue_size = 64


class DualStackServer(AppServer):
    # Listens on IPv6 and IPv4 at once. Browsers resolve "localhost" to ::1
    # first; with an IPv4-only server every new connection on Windows waited
    # ~2 s for the IPv6 attempt to be refused before falling back.
    address_family = socket.AF_INET6

    def server_bind(self):
        try:
            self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
        except (AttributeError, OSError):
            pass
        super().server_bind()


def _make_server(port):
    if socket.has_ipv6:
        try:
            return DualStackServer(("::", port), PathMonsterDBRequestHandler)
        except OSError as e:
            # port busy: let the caller try the next one; anything else
            # (IPv6 disabled on this machine): fall back to IPv4 only
            if getattr(e, 'errno', None) in (98, 10048, 48) or getattr(e, 'winerror', None) == 10048:
                raise
    return AppServer(("", port), PathMonsterDBRequestHandler)


def start_server(ready_event):
    global PORT, HTTP_SERVER
    os.chdir(BASE_DIR)

    for _ in range(20):
        try:
            HTTP_SERVER = _make_server(PORT)
            break
        except OSError:
            PORT += 1
            
    ready_event.set()
    if HTTP_SERVER:
        HTTP_SERVER.serve_forever()

if __name__ == "__main__":
    os.chdir(BASE_DIR)
    monsters = load_monsters()
    spells = load_spells()
    
    ready_event = threading.Event()
    server_thread = threading.Thread(target=start_server, args=(ready_event,), daemon=True)
    server_thread.start()
    ready_event.wait()
    
    if not HTTP_SERVER:
        print("[ERROR] Could not bind server to any available port. Exiting.")
        sys.exit(1)
        
    url = f"http://localhost:{PORT}"
    if "--no-browser" not in sys.argv and not os.environ.get("NO_BROWSER"):
        try:
            webbrowser.open(url)
        except Exception:
            pass
    
    official_count = len([m for m in monsters if not m.get('IsUserCustom')])
    custom_count = len([m for m in monsters if m.get('IsUserCustom')])
    print("=" * 60)
    print("  [PathMonsterDB] Pathfinder 1e Master Sheet Server")
    print(f"  Loaded: {len(monsters):,} Monsters ({official_count:,} Official | {custom_count:,} Custom) | {len(spells):,} Spells")
    print(f"  Server Running: {url}")
    print("=" * 60)
    print("  Press CTRL+C to stop.\n")
    
    try:
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        print("\nServer is shutting down. Goodbye!")
        if HTTP_SERVER:
            try:
                HTTP_SERVER.shutdown()
                HTTP_SERVER.server_close()
            except Exception:
                pass