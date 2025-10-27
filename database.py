import sqlite3
import os
from datetime import datetime

def init_db():
    conn = sqlite3.connect('coco8_prep.db')
    cursor = conn.cursor()

    # 项目表
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS projects (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT UNIQUE NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            status TEXT DEFAULT 'uploading'
        )
    ''')

    # 图片表
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS images (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            project_id INTEGER NOT NULL,
            filename TEXT NOT NULL,
            original_path TEXT NOT NULL,
            processed_path TEXT,
            width INTEGER,
            height INTEGER,
            upload_time TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (project_id) REFERENCES projects (id)
        )
    ''')

    # 标注表 - 添加crop_path字段
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS annotations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            image_id INTEGER NOT NULL,
            class_id INTEGER DEFAULT 0,
            x_center REAL NOT NULL,
            y_center REAL NOT NULL,
            width REAL NOT NULL,
            height REAL NOT NULL,
            crop_path TEXT,  -- 新增字段，存储裁剪图片路径
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (image_id) REFERENCES images (id)
        )
    ''')

    conn.commit()
    conn.close()

def get_db_connection():
    conn = sqlite3.connect('coco8_prep.db')
    conn.row_factory = sqlite3.Row
    return conn
