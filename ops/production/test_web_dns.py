"""Regression test for web proxies after an API-only deployment.

Usage: python3 ops/production/test_web_dns.py NEXUS_WEB_IMAGE SAVANEX_WEB_IMAGE
Requires local images and node:22-alpine. No host ports, credentials or live data.
"""
import argparse
import ipaddress
import subprocess
import time
import uuid
from contextlib import ExitStack


def docker(*args):
    return subprocess.check_output(["docker", *args], text=True, timeout=30).strip()


def get(web, path, post=False):
    flags = ["--post-data={}"] if post else []
    return subprocess.run(
        ["docker", "exec", web, "wget", "-T", "2", "-qO-", *flags, "http://127.0.0.1" + path],
        capture_output=True, text=True, timeout=6, check=False,
    ).stdout


def verify(webs, marker):
    cases = [
        ("nexus", "/_kcs_api_ready", "/health", False),
        ("nexus", "/api/auth/login", "/api/auth/login", True),
        ("nexus", "/auth/login", "/api/auth/login", True),
        ("nexus", "/nexus/api/auth/login", "/api/auth/login", True),
        ("nexus", "/api/documents/pdf?x=1", "/api/documents/pdf?x=1", True),
        ("nexus", "/nexus/api/media/uploads/image", "/api/media/uploads/image", True),
        ("nexus", "/api/school-documents/upload", "/api/school-documents/upload", True),
        ("savanex", "/_kcs_api_ready", "/api/health/", False),
        ("savanex", "/api/health/?x=1", "/api/health/?x=1", False),
    ]
    deadline = time.monotonic() + 20
    for name, path, target, post in cases:
        method = "POST" if post else "GET"
        expected = f"{marker} {name} {method} {target}"
        while get(webs[name], path, post) != expected:
            if time.monotonic() >= deadline:
                raise RuntimeError(f"{name} failed to route {method} {path} to {marker}")
            time.sleep(0.4)
    print(f"{marker}: {len(cases)} proxy checks passed")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("nexus")
    parser.add_argument("savanex")
    images = vars(parser.parse_args())
    network = "web-dns-test-" + uuid.uuid4().hex[:12]
    with ExitStack() as cleanup:
        docker("network", "create", "--internal", network)
        cleanup.callback(docker, "network", "rm", network)
        subnet = ipaddress.ip_network(docker(
            "network", "inspect", network, "-f", "{{(index .IPAM.Config 0).Subnet}}"
        ))

        def start(*args):
            cid = docker("run", "--pull=never", "-d", "--network", network, *args)
            cleanup.callback(docker, "rm", "-f", cid)
            return cid

        def api(marker, address):
            return start(
                "--ip", str(subnet[address]), "--network-alias", "nexus_api",
                "--network-alias", "savanex_api", "-e", "MARKER=" + marker,
                "node:22-alpine", "node", "-e", """
                for (const [name, port] of [['nexus', 5000], ['savanex', 8000]]) {
                  require('node:http').createServer((req, res) => {
                    req.resume();
                    res.end([process.env.MARKER, name, req.method, req.url].join(' '));
                  }).listen(port, '0.0.0.0');
                }
                """,
            )

        first = api("before", 10)
        webs = {name: start(image) for name, image in images.items()}
        verify(webs, "before")
        for cid in webs.values():
            docker("exec", cid, "wget", "-q", "--spider", "http://127.0.0.1/")
        docker("stop", "-t", "1", first)
        for cid in webs.values():
            if get(cid, "/_kcs_api_ready"):
                raise RuntimeError("The upstream check returned success with no API")
        started = time.monotonic()
        api("after", 11)
        verify(webs, "after")
        print(f"Both proxies recovered without a reload in {time.monotonic() - started:.1f}s")


if __name__ == "__main__":
    main()
