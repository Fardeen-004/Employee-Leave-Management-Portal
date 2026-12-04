#!/usr/bin/env bash
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y apache2 nginx
cat > /etc/apache2/ports.conf <<'APACHE_PORTS'
Listen 8080
APACHE_PORTS
cat > /etc/apache2/sites-available/ittechgenie-leave-portal.conf <<'APACHE_SITE'
<VirtualHost *:8080>
    ServerName localhost
    DocumentRoot /var/www/html
    <Directory /var/www/html>
        Options -Indexes +FollowSymLinks
        AllowOverride None
        Require all granted
    </Directory>
    ErrorLog ${APACHE_LOG_DIR}/ittechgenie-error.log
    CustomLog ${APACHE_LOG_DIR}/ittechgenie-access.log combined
</VirtualHost>
APACHE_SITE
a2dissite 000-default.conf
a2ensite ittechgenie-leave-portal.conf
install -d -o azureuser -g www-data -m 0755 /var/www/html
chown -R azureuser:www-data /var/www/html
find /var/www/html -type d -exec chmod 0755 {} \;
find /var/www/html -type f -exec chmod 0644 {} \;
cat > /etc/nginx/sites-available/ittechgenie-leave-portal <<'NGINX_SITE'
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name _;
    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
NGINX_SITE
rm -f /etc/nginx/sites-enabled/default
ln -sfn /etc/nginx/sites-available/ittechgenie-leave-portal /etc/nginx/sites-enabled/ittechgenie-leave-portal
apache2ctl configtest
nginx -t
systemctl enable apache2 nginx
systemctl restart apache2
systemctl restart nginx
 