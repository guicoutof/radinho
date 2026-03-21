#!/bin/bash
# Plan-Flow: End Session
#
# Run this at the end of your AI coding session for brain capture.
# This is a manual fallback for platforms without native lifecycle hooks.
#
# Usage:
#   bash scripts/plan-flow/end-session.sh
#
# What it does:
#   - Creates a session summary in flow/state/last-session.json
#   - Creates a brain session file in flow/brain/sessions/
#   - Updates execution state timestamps
#
# Note: Without transcript stdin (only available in Claude Code),
# session capture will be minimal (timestamp and basic record only).

set -e
cd "$(dirname "$0")/../.."
node scripts/hooks/session-end.cjs
