"""Local PULSE preview, loopback only. Does not modify production or collect data."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import webbrowser

ROOT = Path(__file__).resolve().parents[1]
class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()
    def log_message(self, fmt, *args):
        pass
    def list_directory(self, path):
        self.send_error(403)
        return None
def main():
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=str(ROOT))) as server:
        url = f"http://127.0.0.1:{server.server_port}/index.html"
        print("PULSE - homologacao local")
        print("Acesse:", url, flush=True)
        print("Entre com a conta administrativa do HUB. Abra Inteligencia de Esforco.")
        print("Mantenha esta janela aberta. Ctrl+C encerra a homologacao.", flush=True)
        webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
if __name__ == "__main__":
    main()
