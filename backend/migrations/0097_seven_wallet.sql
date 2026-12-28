-- 7Code 身份一对一。只持久化订单，不把扣款凭证写入订单或流水。
CREATE TABLE seven_links (
 user_id bigint PRIMARY KEY,
 issuer text NOT NULL, subject bigint NOT NULL,
 grant_ref text NOT NULL, proof_hash text NOT NULL, proof_until bigint NOT NULL,
 amount bigint NOT NULL DEFAULT 0, threshold bigint NOT NULL DEFAULT 0, daily bigint NOT NULL DEFAULT 0,
 unit_cost bigint NOT NULL DEFAULT 0, unit_credits bigint NOT NULL DEFAULT 0,
 check_at bigint NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX seven_identity ON seven_links(issuer, subject);
CREATE INDEX seven_links_due ON seven_links (check_at) WHERE amount > 0;
CREATE TABLE seven_orders (
 id varchar(32) PRIMARY KEY,
 user_id bigint NOT NULL,
 amount bigint NOT NULL, quota bigint NOT NULL, credits bigint NOT NULL,
 grant_hash text NOT NULL, automatic boolean NOT NULL, status varchar(20) NOT NULL,
 expires bigint NOT NULL, created bigint NOT NULL, retry_at bigint NOT NULL DEFAULT 0
);
CREATE INDEX seven_orders_recent ON seven_orders(user_id,created);
CREATE UNIQUE INDEX seven_pending ON seven_orders(user_id) WHERE status='pending';
CREATE INDEX seven_retry ON seven_orders(retry_at) WHERE status='pending';
