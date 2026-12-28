# Weitergabe an die Edge Functions von Supabase
if ($supabase = "") {
    return 503 '{"error":"funnel startet bald: https://www.funnel.de"}';
}
default_type application/json;
client_max_body_size 1m;
proxy_http_version 1.1;
proxy_set_header Connection "";
proxy_set_header Cookie "";
proxy_set_header X-Forwarded-For $remote_addr;
proxy_hide_header Set-Cookie;
proxy_ssl_server_name on;
proxy_ssl_verify on;
proxy_ssl_verify_depth 4;
proxy_ssl_trusted_certificate /etc/ssl/certs/ca-certificates.crt;
proxy_connect_timeout 10s;
proxy_read_timeout 160s;
