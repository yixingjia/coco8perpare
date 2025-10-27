from flask import Flask, render_template, request, jsonify, redirect, url_for, send_from_directory
import os
import uuid
from werkzeug.utils import secure_filename
from database import init_db, get_db_connection
from PIL import Image
import json

app = Flask(__name__)
app.config['SECRET_KEY'] = 'your-secret-key-here'
app.config['UPLOAD_FOLDER'] = 'uploads'
app.config['MAX_CONTENT_LENGTH'] = 16 * 1024 * 1024  # 16MB max file size

# 允许的图片格式
ALLOWED_EXTENSIONS = {'png', 'jpg', 'jpeg', 'bmp', 'gif'}

def allowed_file(filename):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS

def ensure_upload_folder(project_name):
    """确保项目的上传目录存在"""
    project_folder = os.path.join(app.config['UPLOAD_FOLDER'], project_name)
    original_folder = os.path.join(project_folder, 'original')
    processed_folder = os.path.join(project_folder, 'processed')

    for folder in [project_folder, original_folder, processed_folder]:
        if not os.path.exists(folder):
            os.makedirs(folder)

    return original_folder, processed_folder

@app.route('/')
def index():
    """首页 - 显示所有项目"""
    conn = get_db_connection()
    projects = conn.execute('SELECT * FROM projects ORDER BY created_at DESC').fetchall()
    conn.close()
    return render_template('index.html', projects=projects)

@app.route('/create_project', methods=['GET', 'POST'])
def create_project():
    """创建新项目"""
    if request.method == 'POST':
        project_name = request.form['project_name']

        if not project_name:
            return render_template('create_project.html', error='项目名称不能为空')

        conn = get_db_connection()

        # 检查项目名是否已存在
        existing = conn.execute(
            'SELECT id FROM projects WHERE name = ?', (project_name,)
        ).fetchone()

        if existing:
            conn.close()
            return render_template('create_project.html', error='项目名称已存在')

        # 创建新项目
        conn.execute(
            'INSERT INTO projects (name) VALUES (?)',
            (project_name,)
        )
        conn.commit()
        project_id = conn.execute(
            'SELECT id FROM projects WHERE name = ?', (project_name,)
        ).fetchone()['id']
        conn.close()

        # 确保上传目录存在
        ensure_upload_folder(project_name)

        return redirect(url_for('upload_images', project_id=project_id))

    return render_template('create_project.html')

@app.route('/project/<int:project_id>/upload', methods=['GET', 'POST'])
def upload_images(project_id):
    """上传图片到项目"""
    conn = get_db_connection()
    project = conn.execute('SELECT * FROM projects WHERE id = ?', (project_id,)).fetchone()

    if request.method == 'POST':
        if 'images' not in request.files:
            return render_template('upload_images.html', project=project, error='没有选择文件')

        files = request.files.getlist('images')
        original_folder, processed_folder = ensure_upload_folder(project['name'])

        uploaded_files = []
        for file in files:
            if file and allowed_file(file.filename):
                filename = secure_filename(file.filename)
                # 生成唯一文件名避免冲突
                unique_filename = f"{uuid.uuid4().hex}_{filename}"
                filepath = os.path.join(original_folder, unique_filename)

                # 保存原图
                file.save(filepath)

                # 获取图片尺寸
                with Image.open(filepath) as img:
                    width, height = img.size

                # 保存到数据库 - 同时保存原始文件名和UUID文件名
                conn.execute(
                    'INSERT INTO images (project_id, filename, original_path, width, height) VALUES (?, ?, ?, ?, ?)',
                    (project_id, filename, unique_filename, width, height)  # 注意这里改为保存unique_filename
                )

                uploaded_files.append(filename)

        conn.commit()
        conn.close()

        if uploaded_files:
            return redirect(url_for('edit_images', project_id=project_id))
        else:
            return render_template('upload_images.html', project=project, error='没有成功上传任何图片')

    conn.close()
    return render_template('upload_images.html', project=project)

@app.route('/project/<int:project_id>/edit')
def edit_images(project_id):
    """编辑图片页面"""
    conn = get_db_connection()
    project = conn.execute('SELECT * FROM projects WHERE id = ?', (project_id,)).fetchone()
    images = conn.execute(
        'SELECT * FROM images WHERE project_id = ? ORDER BY upload_time',
        (project_id,)
    ).fetchall()
    conn.close()

    return render_template('edit_images.html', project=project, images=images)

@app.route('/api/image/<int:image_id>/annotations', methods=['GET', 'POST', 'DELETE'])
def handle_annotations(image_id):
    """处理标注的API"""
    conn = get_db_connection()

    if request.method == 'GET':
        # 获取图片的所有标注
        annotations = conn.execute(
            'SELECT * FROM annotations WHERE image_id = ?',
            (image_id,)
        ).fetchall()
        result = [dict(ann) for ann in annotations]
        conn.close()
        return jsonify(result)

    elif request.method == 'POST':
        # 添加新标注
        data = request.json

        # 先获取图片信息
        image_info = conn.execute(
            'SELECT i.*, p.name as project_name FROM images i JOIN projects p ON i.project_id = p.id WHERE i.id = ?',
            (image_id,)
        ).fetchone()

        if not image_info:
            conn.close()
            return jsonify({'success': False, 'error': '图片不存在'})

        # 插入标注记录
        conn.execute(
            'INSERT INTO annotations (image_id, x_center, y_center, width, height, class_id) VALUES (?, ?, ?, ?, ?, ?)',
            (image_id, data['x_center'], data['y_center'], data['width'], data['height'], data.get('class_id', 0))
        )
        conn.commit()
        annotation_id = conn.execute('SELECT last_insert_rowid()').fetchone()[0]

        # 保存标注区域为PNG
        crop_success = save_annotation_crop(image_info, data, annotation_id)

        conn.close()
        return jsonify({'id': annotation_id, 'success': True, 'crop_saved': crop_success})

    elif request.method == 'DELETE':
        # 删除标注
        annotation_id = request.args.get('annotation_id')
        if annotation_id:
            # 同时删除对应的裁剪图片
            annotation = conn.execute(
                'SELECT * FROM annotations WHERE id = ? AND image_id = ?',
                (annotation_id, image_id)
            ).fetchone()

            if annotation:
                # 删除裁剪图片文件，传递类别ID
                delete_annotation_crop(annotation_id, annotation['class_id'])

            conn.execute(
                'DELETE FROM annotations WHERE id = ? AND image_id = ?',
                (annotation_id, image_id)
            )
            conn.commit()
        conn.close()
        return jsonify({'success': True})

def save_annotation_crop(image_info, annotation_data, annotation_id):
    """保存标注区域为PNG图片"""
    try:
        # 构建原图路径
        project_name = image_info['project_name']
        original_folder = os.path.join(app.config['UPLOAD_FOLDER'], project_name, 'original')
        original_path = os.path.join(original_folder, image_info['original_path'])

        # 创建裁剪图片目录
        crops_folder = os.path.join(app.config['UPLOAD_FOLDER'], project_name, 'crops')
        if not os.path.exists(crops_folder):
            os.makedirs(crops_folder)
        # 获取类别ID
        class_id = annotation_data.get('class_id', 0)

        # 裁剪图片文件名
        crop_filename = f"crop_{class_id}_{annotation_id}.png"
        crop_path = os.path.join(crops_folder, crop_filename)

        # 打开原图
        with Image.open(original_path) as img:
            img_width, img_height = img.size

            # 计算实际像素坐标
            x_center = annotation_data['x_center'] * img_width
            y_center = annotation_data['y_center'] * img_height
            bbox_width = annotation_data['width'] * img_width
            bbox_height = annotation_data['height'] * img_height

            # 计算边界框的左上角和右下角坐标
            x1 = int(x_center - bbox_width / 2)
            y1 = int(y_center - bbox_height / 2)
            x2 = int(x_center + bbox_width / 2)
            y2 = int(y_center + bbox_height / 2)

            # 确保坐标在图片范围内
            x1 = max(0, x1)
            y1 = max(0, y1)
            x2 = min(img_width, x2)
            y2 = min(img_height, y2)

            # 检查边界框是否有效
            if x2 <= x1 or y2 <= y1:
                print(f"无效的边界框: ({x1}, {y1}, {x2}, {y2})")
                return False

            # 裁剪图片
            crop_img = img.crop((x1, y1, x2, y2))

            # 保存为PNG
            crop_img.save(crop_path, 'PNG')
            print(f"保存裁剪图片: {crop_path}")

            # 更新数据库，保存裁剪图片路径
            conn = get_db_connection()
            relative_crop_path = os.path.join('crops', crop_filename)
            conn.execute(
                'UPDATE annotations SET crop_path = ? WHERE id = ?',
                (relative_crop_path, annotation_id)
            )
            conn.commit()
            conn.close()

            return True

    except Exception as e:
        print(f"保存标注区域失败: {e}")
        return False

def delete_annotation_crop(annotation_id, class_id=None):
    """删除标注对应的裁剪图片"""
    try:
        # 查找所有可能的裁剪图片文件
        crops_folders = []
        for root, dirs, files in os.walk(app.config['UPLOAD_FOLDER']):
            for dir_name in dirs:
                if dir_name == 'crops':
                    crops_folders.append(os.path.join(root, dir_name))

        # 删除匹配的裁剪图片
        for crops_folder in crops_folders:
            # 如果提供了class_id，优先使用包含class_id的文件名模式
            if class_id is not None:
                crop_pattern = f"crop_{class_id}_{annotation_id}.png"
                file_path = os.path.join(crops_folder, crop_pattern)
                if os.path.exists(file_path):
                    os.remove(file_path)
                    print(f"删除裁剪图片: {file_path}")
                    return

            # 如果没有提供class_id或没找到，尝试其他可能的模式
            crop_patterns = [
                f"crop_*_{annotation_id}.png",  # 新的命名模式
                f"crop_{annotation_id}.png"     # 旧的命名模式（兼容性）
            ]

            for pattern in crop_patterns:
                for filename in os.listdir(crops_folder):
                    if (pattern == f"crop_*_{annotation_id}.png" and
                        filename.startswith("crop_") and
                        filename.endswith(f"_{annotation_id}.png")) or \
                       (pattern == f"crop_{annotation_id}.png" and
                        filename == f"crop_{annotation_id}.png"):
                        file_path = os.path.join(crops_folder, filename)
                        os.remove(file_path)
                        print(f"删除裁剪图片: {file_path}")

    except Exception as e:
        print(f"删除裁剪图片失败: {e}")

@app.route('/crops/<project_name>/<path:filename>')
def serve_crop(project_name, filename):
    """提供裁剪图片访问"""
    crops_folder = os.path.join(app.config['UPLOAD_FOLDER'], project_name, 'crops')
    return send_from_directory(crops_folder, filename)

@app.route('/uploads/<project_name>/<path:filename>')
def serve_image(project_name, filename):
    """提供图片访问"""
    # 构建正确的文件路径
    original_folder = os.path.join(app.config['UPLOAD_FOLDER'], project_name, 'original')

    # 调试信息
    print(f"查找图片: {filename}")
    print(f"在目录: {original_folder}")

    # 检查文件是否存在
    file_path = os.path.join(original_folder, filename)
    if not os.path.exists(file_path):
        print(f"文件不存在: {file_path}")
        # 列出目录内容以便调试
        if os.path.exists(original_folder):
            files = os.listdir(original_folder)
            print(f"目录中的文件: {files}")
        return "File not found", 404

    return send_from_directory(original_folder, filename)

@app.route('/export_coco8/<int:project_id>')
def export_coco8(project_id):
    """导出为COCO8格式"""
    conn = get_db_connection()
    project = conn.execute('SELECT * FROM projects WHERE id = ?', (project_id,)).fetchone()
    images = conn.execute(
        '''SELECT i.*, COUNT(a.id) as annotation_count
           FROM images i LEFT JOIN annotations a ON i.id = a.image_id
           WHERE i.project_id = ? GROUP BY i.id''',
        (project_id,)
    ).fetchall()

    # 创建COCO8目录结构
    base_dir = f"coco8_{project['name']}"
    os.makedirs(os.path.join(base_dir, 'images', 'train'), exist_ok=True)
    os.makedirs(os.path.join(base_dir, 'labels', 'train'), exist_ok=True)

    # 创建裁剪图片目录（可选）
    os.makedirs(os.path.join(base_dir, 'crops'), exist_ok=True)

    # 生成YAML配置文件
    yaml_content = f"""path: ../{base_dir}
train: images/train
val: images/train

names:
  0: object
"""

    with open(os.path.join(base_dir, f"{project['name']}.yaml"), 'w') as f:
        f.write(yaml_content)

    # 获取项目的原始图片目录
    original_folder = os.path.join(app.config['UPLOAD_FOLDER'], project['name'], 'original')
    crops_folder = os.path.join(app.config['UPLOAD_FOLDER'], project['name'], 'crops')

    # 处理每张图片和标注
    exported_count = 0
    for img in images:
        # 构建原始图片的完整路径
        original_img_path = os.path.join(original_folder, img['original_path'])

        # 检查文件是否存在
        if not os.path.exists(original_img_path):
            print(f"警告：图片文件不存在，跳过 {original_img_path}")
            continue

        # 目标图片路径
        img_filename = os.path.basename(img['original_path'])
        target_img_path = os.path.join(base_dir, 'images', 'train', img_filename)

        try:
            # 打开原图并调整大小为640x480
            with Image.open(original_img_path) as image:
                resized_img = image.resize((640, 480), Image.Resampling.LANCZOS)
                resized_img.save(target_img_path)

                # 生成标注文件
                label_filename = os.path.splitext(img_filename)[0] + '.txt'
                label_path = os.path.join(base_dir, 'labels', 'train', label_filename)

                annotations = conn.execute(
                    'SELECT * FROM annotations WHERE image_id = ?', (img['id'],)
                ).fetchall()

                with open(label_path, 'w') as f:
                    for ann in annotations:
                        f.write(f"{ann['class_id']} {ann['x_center']} {ann['y_center']} {ann['width']} {ann['height']}\n")
                        # 如果存在裁剪图片，复制到导出目录
                        if ann['crop_path']:
                            crop_filename = os.path.basename(ann['crop_path'])
                            source_crop_path = os.path.join(crops_folder, crop_filename)
                            target_crop_path = os.path.join(base_dir, 'crops', crop_filename)

                            if os.path.exists(source_crop_path):
                                import shutil
                                shutil.copy2(source_crop_path, target_crop_path)
                                print(f"复制裁剪图片: {crop_filename}")

                exported_count += 1
                print(f"成功导出图片: {img_filename}")

        except Exception as e:
            print(f"处理图片 {original_img_path} 时出错: {e}")
            continue

    conn.close()

    if exported_count > 0:
        return jsonify({'success': True, 'export_path': base_dir, 'exported_count': exported_count})
    else:
        return jsonify({'success': False, 'error': '没有成功导出任何图片'})

if __name__ == '__main__':
    app.run(debug=True, host='0.0.0.0', port=5555)
