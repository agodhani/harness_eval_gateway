"""Optional Flightdeck bridge (off unless ``FLIGHTDECK_URL`` is set).

Exports a finished sandbox's events to a Flightdeck run as telemetry spans
and replays its agent actions through Flightdeck's policy preflight. The
standalone product never imports a Flightdeck dependency or calls out
unless the bridge is configured.
"""
