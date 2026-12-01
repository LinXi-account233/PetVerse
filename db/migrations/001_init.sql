-- PetVerse 迁移脚本 001_init
-- 作用：RDS MySQL 的世界存档主表 worlds
-- 规则：本目录下 .sql 按文件名升序执行，已执行版本记录在 schema_migrations 表
-- 注意：请勿在注释里写分号，脚本以分号切分成多条语句逐条执行

CREATE TABLE IF NOT EXISTS worlds (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    title VARCHAR(128) NOT NULL,
    story VARCHAR(512) DEFAULT '',
    source VARCHAR(16) DEFAULT 'ai',
    world_json LONGTEXT NOT NULL,
    created_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
