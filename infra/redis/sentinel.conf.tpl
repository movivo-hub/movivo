port 26379
bind 0.0.0.0
protected-mode no
dir /tmp

sentinel resolve-hostnames yes
sentinel announce-hostnames yes

sentinel monitor movivo-master redis-master 6379 2

sentinel auth-pass movivo-master @REDIS_PASSWORD@

sentinel down-after-milliseconds movivo-master 5000
sentinel failover-timeout movivo-master 15000
sentinel parallel-syncs movivo-master 1

requirepass @REDIS_PASSWORD@

loglevel notice
logfile ""
