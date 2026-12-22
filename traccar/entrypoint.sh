#!/bin/sh
set -eu

if [ -z "${TRACCAR_WEBHOOK_SECRET:-}" ]; then
  echo "ERROR: TRACCAR_WEBHOOK_SECRET is required" >&2
  exit 1
fi

# Escape XML special characters before substituting into traccar.xml
ESCAPED_SECRET=$(printf '%s' "$TRACCAR_WEBHOOK_SECRET" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' -e 's/"/\&quot;/g' -e "s/'/\&apos;/g")
sed "s|__TRACCAR_WEBHOOK_SECRET__|${ESCAPED_SECRET}|g" /opt/traccar/conf/traccar.xml.template > /opt/traccar/conf/traccar.xml

exec java -jar tracker-server.jar conf/traccar.xml
