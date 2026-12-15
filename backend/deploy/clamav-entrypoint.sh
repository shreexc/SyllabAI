#!/bin/sh
set -eu

freshclam --config-file=/etc/clamav/freshclam.conf
freshclam --config-file=/etc/clamav/freshclam.conf --daemon
exec clamd --config-file=/etc/clamav/clamd.conf --foreground=true
