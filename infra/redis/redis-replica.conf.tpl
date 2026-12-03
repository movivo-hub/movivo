port 6379
bind 0.0.0.0
protected-mode yes
tcp-keepalive 60
timeout 0

requirepass @REDIS_PASSWORD@
masterauth @REDIS_PASSWORD@

replicaof redis-master 6379
replica-read-only yes
replica-serve-stale-data yes
replica-priority 100
replica-announce-ip redis-replica
replica-announce-port 6379

appendonly yes
appendfsync everysec
appendfilename "appendonly.aof"
appenddirname "appendonlydir"
dir /data
save 900 1

maxmemory 512mb
maxmemory-policy noeviction

enable-debug-command no
enable-module-command no
enable-protected-configs no

loglevel notice
logfile ""
