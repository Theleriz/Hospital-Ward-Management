#!/usr/bin/env bash
set -euo pipefail

# Run against an already started test stack. For self-signed TLS, set
# CURL_CA_BUNDLE to the test certificate copied from the frontend container.
staff_http=${MEDBASE_HEADERS_HTTP_URL:-http://127.0.0.1:8080}
staff_https=${MEDBASE_HEADERS_HTTPS_URL:-https://127.0.0.1:8443}
board_http=${MEDBASE_HEADERS_BOARD_URL:-http://127.0.0.1:8081}
if [[ $staff_http != http://* || $staff_https != https://* || $board_http != http://* ]]; then
    printf 'FAIL Staff HTTP and board URLs must use http://, and staff HTTPS must use https://.\n' >&2
    exit 1
fi

# -q ignores .curlrc so this check does not pick up local cookies or TLS options.
curl_args=(--silent --globoff --proto '=http,https' --connect-timeout 3 --max-time 8)
passed=0
failed=0

check_header() {
    local headers=$1 name=$2 expected=$3 problem
    problem=$(awk -v name="$name" -v expected="$expected" '
        /^HTTP\// { matches = 0; next }
        {
            colon = index($0, ":")
            if (colon && tolower(substr($0, 1, colon - 1)) == tolower(name)) {
                value = substr($0, colon + 1)
                gsub(/^[ \t]+|[ \t\r]+$/, "", value)
                matches++
            }
        }
        END {
            if (matches == 0) print "missing"
            else if (matches > 1) print "duplicate"
            else if (value != expected) print "unexpected value"
        }
    ' <<< "$headers")
    if [[ -n $problem ]]; then
        printf '  %s: %s\n' "$name" "$problem" >&2
        return 1
    fi
}

check_response() {
    local label=$1 url=$2 expected_status=$3 scope=$4 expected_type=${5:-} response status result=0
    if response=$(curl -q "${curl_args[@]}" --dump-header - --output /dev/null --write-out '%{http_code}' -- "$url"); then
        status=${response##*$'\n'}
    else
        printf 'FAIL %s (curl exit %s)\n' "$label" "$?" >&2
        ((failed += 1))
        return
    fi

    if [[ $status != "$expected_status" ]]; then
        printf '  expected HTTP %s, received %s\n' "$expected_status" "$status" >&2
        result=1
    fi
    check_header "$response" X-Content-Type-Options nosniff || result=1
    check_header "$response" X-Frame-Options DENY || result=1
    check_header "$response" Referrer-Policy no-referrer || result=1
    if [[ -n $expected_type ]] && ! check_header "$response" Content-Type "$expected_type"; then
        result=1
    fi

    if [[ $scope == staff ]]; then
        check_header "$response" Permissions-Policy 'camera=(self), microphone=(), geolocation=()' || result=1
    else
        check_header "$response" Content-Security-Policy \
            "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'" || result=1
        if [[ $scope == board-summary ]]; then
            check_header "$response" Cache-Control no-store || result=1
        fi
    fi

    if ((result == 0)); then
        printf 'PASS %s (HTTP %s)\n' "$label" "$status"
        ((passed += 1))
    else
        printf 'FAIL %s\n' "$label" >&2
        ((failed += 1))
    fi
}

check_response 'Staff HTTP' "${staff_http%/}/" 200 staff
check_response 'Staff HTTPS' "${staff_https%/}/" 200 staff
check_response 'Staff API health' "${staff_http%/}/api/health" 200 staff
check_response 'Staff API without a session' "${staff_https%/}/api/auth/me" 401 staff
check_response 'Unknown FastAPI route' "${staff_https%/}/api/security-headers-not-found" 404 staff
check_response 'Board route on the staff port' "${staff_http%/}/api/board/summary" 404 staff
check_response 'Swagger UI' "${staff_https%/}/api/docs" 200 staff

# Use the entry assets from the built Vite page, since their names include hashes.
staff_html=$(curl -q "${curl_args[@]}" --fail -- "${staff_https%/}/") || staff_html=
check_asset() {
    local extension=$1 mime_type=$2
    if [[ $staff_html =~ (src|href)=\"(/assets/[[:alnum:]_.-]+[.]$extension)\" ]]; then
        check_response "Staff asset .$extension" "${staff_https%/}${BASH_REMATCH[2]}" 200 staff "$mime_type"
    else
        printf 'FAIL Staff asset .%s (entry path missing from the HTTPS page)\n' "$extension" >&2
        ((failed += 1))
    fi
}
check_asset js application/javascript
check_asset css text/css

check_response 'Corridor board' "${board_http%/}/" 200 board
check_response 'Corridor board summary' "${board_http%/}/api/board/summary" 200 board-summary
check_response 'Staff route on the corridor board port' "${board_http%/}/api/auth/me" 404 board

printf '%s passed, %s failed\n' "$passed" "$failed"
((failed == 0))
