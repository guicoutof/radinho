#!/bin/bash
# Plan-Flow: Start Session
#
# Run this at the start of your AI coding session to get resume context.
# This is a manual fallback for platforms without native lifecycle hooks.
#
# Usage:
#   bash scripts/plan-flow/start-session.sh
#
# What it does:
#   - Reads execution state from flow/state/current.json
#   - Outputs resume context (plan name, phase progress, etc.)
#   - Reports autopilot mode status

set -e
cd "$(dirname "$0")/../.."
node scripts/hooks/session-start.cjs
