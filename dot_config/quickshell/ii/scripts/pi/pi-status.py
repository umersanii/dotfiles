#!/usr/bin/env python3
"""Snapshot of the Raspberry Pi's health as one JSON object.

Source of truth lives in the laptop's quickshell config
(~/.config/quickshell/ii/scripts/pi/pi-status.py); the bar's PiButton copies it to
~/scripts/pi-status.py on the Pi and runs it over SSH. Every section degrades to
null on failure so one broken source never blanks the whole widget.
"""
import json
import os
import shutil
import subprocess

UNITS = [
    "pihole-FTL", "cloudflared", "tailscaled", "docker", "postgresql@15-main",
    "kangal-backend", "badcomputer", "oled_display", "fail2ban",
]


def run(cmd, timeout=5):
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return r.stdout
    except Exception:
        return ""


def section(fn):
    try:
        return fn()
    except Exception:
        return None


def health():
    with open("/sys/class/thermal/thermal_zone0/temp") as f:
        temp = int(f.read()) / 1000
    with open("/proc/loadavg") as f:
        load = [float(x) for x in f.read().split()[:3]]
    mem = {}
    with open("/proc/meminfo") as f:
        for line in f:
            k, v = line.split(":")
            mem[k] = int(v.split()[0]) * 1024
    with open("/proc/uptime") as f:
        uptime = float(f.read().split()[0])
    disk = shutil.disk_usage("/")
    # vcgencmd get_throttled -> throttled=0x50000
    # bit 0 under-voltage now, 2 throttled now, 16 under-voltage since boot, 18 throttled since boot
    raw = run(["vcgencmd", "get_throttled"]).strip().split("=")[-1]
    t = int(raw, 16) if raw.startswith("0x") else 0
    return {
        "temp": round(temp, 1),
        "load": load,
        "cpus": os.cpu_count(),
        "memUsed": mem["MemTotal"] - mem["MemAvailable"],
        "memTotal": mem["MemTotal"],
        "diskUsed": disk.used,
        "diskTotal": disk.total,
        "uptime": int(uptime),
        "underVoltageNow": bool(t & 0x1),
        "throttledNow": bool(t & 0x4),
        "underVoltageSinceBoot": bool(t & 0x10000),
        "throttledSinceBoot": bool(t & 0x40000),
    }


def pihole():
    s = json.loads(run(["sudo", "-n", "pihole", "api", "stats/summary"]))
    b = json.loads(run(["sudo", "-n", "pihole", "api", "dns/blocking"]))
    q = s["queries"]
    return {
        "total": q["total"],
        "blocked": q["blocked"],
        "percent": round(q["percent_blocked"], 1),
        "blocking": b.get("blocking") == "enabled",
        "timer": b.get("timer"),
        "clients": s.get("clients", {}).get("active"),
    }


def kuma():
    sql = (
        "select m.name, "
        "(select status from heartbeat h where h.monitor_id=m.id order by time desc limit 1), "
        "(select ping from heartbeat h where h.monitor_id=m.id order by time desc limit 1) "
        "from monitor m where m.active=1 order by m.name;"
    )
    out = run(["docker", "exec", "uptime-kuma", "sqlite3", "/app/data/kuma.db", sql])
    monitors = []
    for line in out.splitlines():
        name, status, ping = (line.split("|") + ["", ""])[:3]
        monitors.append({
            "name": name,
            "up": status == "1",
            "ping": int(float(ping)) if ping else None,
        })
    return monitors


def units():
    states = run(["systemctl", "is-active", *UNITS]).split()
    failed = run(["systemctl", "--failed", "--no-legend", "--plain"]).split("\n")
    return {
        "watched": [{"name": n, "active": s == "active"} for n, s in zip(UNITS, states)],
        "failed": [l.split()[0] for l in failed if l.strip()],
    }


def containers():
    out = run(["docker", "ps", "-a", "--format", "{{.Names}}|{{.State}}|{{.Status}}"])
    res = []
    for line in out.splitlines():
        name, state, status = line.split("|", 2)
        res.append({
            "name": name,
            "running": state == "running",
            "unhealthy": "unhealthy" in status,
        })
    return res


print(json.dumps({
    "health": section(health),
    "pihole": section(pihole),
    "monitors": section(kuma),
    "units": section(units),
    "containers": section(containers),
}))
