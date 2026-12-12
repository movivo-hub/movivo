<?php
$config['product_name'] = 'MOVIVO Webmail';
$config['language'] = 'pt_BR';
$config['username_domain'] = 'movivo.com.br';
$config['use_https'] = true;
$config['proxy_whitelist'] = ['172.16.0.0/12'];
$config['ip_check'] = false;
$config['session_lifetime'] = 60;
$config['login_autocomplete'] = 2;
$config['x_frame_options'] = 'deny';
$config['imap_conn_options'] = ['ssl' => ['verify_peer' => true, 'verify_peer_name' => true, 'peer_name' => 'mail.movivo.com.br']];
$config['smtp_conn_options'] = ['ssl' => ['verify_peer' => true, 'verify_peer_name' => true, 'peer_name' => 'mail.movivo.com.br']];
