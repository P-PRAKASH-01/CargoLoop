#!/bin/sh
set -eu

if [ -z "${TRACCAR_WEBHOOK_SECRET:-}" ]; then
  echo "ERROR: TRACCAR_WEBHOOK_SECRET is required" >&2
  exit 1
fi

# Escape XML special characters and substitute literally via awk ENVIRON (safe for \, |, /, &, $)
ESCAPED_SECRET=$(awk '
BEGIN {
  s = ENVIRON["TRACCAR_WEBHOOK_SECRET"]
  gsub(/&/, "\\&amp;", s)
  gsub(/</, "\\&lt;", s)
  gsub(/>/, "\\&gt;", s)
  gsub(/"/, "\\&quot;", s)
  gsub(/\047/, "\\&apos;", s)
  printf "%s", s
}')
export ESCAPED_SECRET

awk -v placeholder="__TRACCAR_WEBHOOK_SECRET__" '
BEGIN {
  secret = ENVIRON["ESCAPED_SECRET"]
  plen = length(placeholder)
}
{
  line = $0
  out = ""
  while ((idx = index(line, placeholder)) > 0) {
    out = out substr(line, 1, idx - 1) secret
    line = substr(line, idx + plen)
  }
  print out line
}' /opt/traccar/conf/traccar.xml.template > /opt/traccar/conf/traccar.xml

exec java -jar tracker-server.jar conf/traccar.xml
