#!/usr/bin/env python3
"""Relay stdin/stdout to a pseudo-terminal so interactive shells behave normally."""
import os
import pty
import select
import subprocess
import sys


def main() -> int:
    if len(sys.argv) < 2:
        print('usage: pty-relay.py SHELL', file=sys.stderr)
        return 2
    master, slave = pty.openpty()
    proc = subprocess.Popen(
        [sys.argv[1]],
        stdin=slave,
        stdout=slave,
        stderr=slave,
        close_fds=True,
        env=os.environ.copy(),
    )
    os.close(slave)
    stdin_open = True
    try:
        while True:
            watch = [master] + ([0] if stdin_open else [])
            readable, _, _ = select.select(watch, [], [])
            if 0 in readable:
                try:
                    data = os.read(0, 4096)
                except OSError:
                    data = b''
                if not data:
                    stdin_open = False
                else:
                    try:
                        os.write(master, data)
                    except OSError:
                        break
            if master in readable:
                try:
                    data = os.read(master, 4096)
                except OSError:
                    break
                if not data:
                    break
                try:
                    os.write(1, data)
                except OSError:
                    break
    finally:
        try:
            proc.wait(timeout=2)
        except Exception:
            proc.kill()
        os.close(master)
    return proc.returncode or 0


if __name__ == '__main__':
    raise SystemExit(main())