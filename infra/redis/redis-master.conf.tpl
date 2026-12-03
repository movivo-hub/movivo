port 6379
bind 0.0.0.0
protected-mode yes
tcp-backlog 511
tcp-keepalive 60
timeout 0

requirepass @REDIS_PASSWORD@
masterauth @REDIS_PASSWORD@

appendonly yes
appendfsync everysec
appendfilename "appendonly.aof"
appenddirname "appendonlydir"
auto-aof-rewrite-percentage 100
auto-aof-rewrite-min-size 64mb
aof-use-rdb-preamble yes
dir /data
save 900 1
save 300 10
stop-writes-on-bgsave-error yes
rdbcompression yes
rdbchecksum yes

maxmemory 512mb
maxmemory-policy noeviction

repl-diskless-sync yes
repl-diskless-sync-delay 5
replica-serve-stale-data yes
min-replicas-to-write 0
min-replicas-max-lag 10
replica-announce-ip redis-master
replica-announce-port 6379

enable-debug-command no
enable-module-command no
enable-protected-configs no

loglevel notice
logfile ""
