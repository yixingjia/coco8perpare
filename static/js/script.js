class ImageEditor {
    constructor() {
        this.currentImageId = null;
        this.currentBbox = null;
        this.cropper = null;
        this.isDrawing = false;
        this.annotations = [];
        
        this.init();
    }

    init() {
        console.log('初始化图片编辑器...');
        this.initializeEventListeners();
        this.loadAnnotationCounts();
    }

    initializeEventListeners() {
        console.log('绑定事件监听器...');
        
        // 使用事件委托处理图片点击
        document.getElementById('imageList').addEventListener('click', (e) => {
            const imageItem = e.target.closest('.image-item');
            if (imageItem) {
                e.preventDefault();
                const imageId = imageItem.dataset.imageId;
                const filename = imageItem.dataset.imageFilename;
                const projectName = document.getElementById('projectName').value;
                
                // 构建图片URL
                const imageUrl = `/uploads/${projectName}/${filename}`;
                console.log('选择图片:', imageId, imageUrl);
                
                this.selectImage(imageId, imageUrl);
            }
        });

        // 标注按钮
        document.getElementById('addBboxBtn').addEventListener('click', () => {
            console.log('点击添加边界框');
            this.startBboxDrawing();
        });
        
        document.getElementById('clearBboxBtn').addEventListener('click', () => {
            console.log('点击清除边界框');
            this.clearCurrentBbox();
        });
        
        document.getElementById('saveAnnotationBtn').addEventListener('click', () => {
            console.log('点击保存标注');
            this.saveAnnotation();
        });

        // 导出按钮
        document.getElementById('exportBtn').addEventListener('click', () => {
            console.log('点击导出');
            this.exportCoco8();
        });

        console.log('事件监听器绑定完成');
    }

    async selectImage(imageId, imageUrl) {
        console.log('选择图片:', imageId, imageUrl);
        
        this.currentImageId = imageId;
        document.getElementById('currentImageId').value = imageId;
        
        // 显示图片容器，隐藏提示信息
        document.getElementById('imageContainer').style.display = 'block';
        document.getElementById('noImageMessage').style.display = 'none';
        
        // 更新图片源
        const imgElement = document.getElementById('editImage');
        console.log('设置图片源:', imageUrl);
        
        // 先显示加载中
        imgElement.style.display = 'none';
        
        // 设置图片加载完成后的回调
        imgElement.onload = () => {
            console.log('图片加载完成');
            imgElement.style.display = 'block';
            this.initializeCropper();
        };
        
        imgElement.onerror = () => {
            console.error('图片加载失败:', imageUrl);
            alert('图片加载失败，请检查文件路径');
        };
        
        imgElement.src = imageUrl;
        
        // 启用按钮
        document.getElementById('addBboxBtn').disabled = false;
        document.getElementById('clearBboxBtn').disabled = false;
        
        // 加载标注
        await this.loadAnnotations();
    }

    initializeCropper() {
        console.log('初始化裁剪器...');
        const image = document.getElementById('editImage');
        
        if (this.cropper) {
            this.cropper.destroy();
        }
        
        // 简单的图片显示，不进行复杂的裁剪
        // 主要专注于边界框标注功能
        console.log('裁剪器初始化完成');
    }

    startBboxDrawing() {
        console.log('开始绘制边界框');
        this.isDrawing = true;
        this.createBboxOverlay();
    }

    createBboxOverlay() {
        console.log('创建边界框叠加层');
        const container = document.getElementById('imageContainer');
        const imgElement = document.getElementById('editImage');
        const imgRect = imgElement.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        
        // 计算图片在容器内的偏移量
        const imgOffsetX = imgRect.left - containerRect.left;
        const imgOffsetY = imgRect.top - containerRect.top;
        
        // 移除现有的边界框
        this.clearCurrentBbox();
        document.getElementById('classId').value = '0';    
        this.currentBbox = document.createElement('div');
        this.currentBbox.className = 'bbox-overlay';
        
        // 设置初始位置在图片中心
        const initialWidth = 100;
        const initialHeight = 100;
        const initialLeft = imgOffsetX + (imgRect.width - initialWidth) / 2;
        const initialTop = imgOffsetY + (imgRect.height - initialHeight) / 2;
        
        this.currentBbox.style.cssText = `
            position: absolute;
            border: 2px solid red;
            background: rgba(255,0,0,0.2);
            cursor: move;
            width: ${initialWidth}px;
            height: ${initialHeight}px;
            left: ${initialLeft}px;
            top: ${initialTop}px;
        `;
        
        // 添加调整大小的手柄
        this.addResizeHandles(this.currentBbox);
        
        container.style.position = 'relative';
        container.appendChild(this.currentBbox);
        this.makeDraggable(this.currentBbox);
        this.updateBboxValues();
        
        console.log('边界框创建完成');
    }

    addResizeHandles(bbox) {
        const handles = ['nw', 'ne', 'sw', 'se'];
        handles.forEach(pos => {
            const handle = document.createElement('div');
            handle.className = `bbox-handle bbox-handle-${pos}`;
            handle.style.cssText = `
                position: absolute;
                width: 10px;
                height: 10px;
                background: red;
                border: 1px solid white;
            `;
            
            // 设置手柄位置
            switch(pos) {
                case 'nw':
                    handle.style.top = '-5px';
                    handle.style.left = '-5px';
                    handle.style.cursor = 'nw-resize';
                    break;
                case 'ne':
                    handle.style.top = '-5px';
                    handle.style.right = '-5px';
                    handle.style.cursor = 'ne-resize';
                    break;
                case 'sw':
                    handle.style.bottom = '-5px';
                    handle.style.left = '-5px';
                    handle.style.cursor = 'sw-resize';
                    break;
                case 'se':
                    handle.style.bottom = '-5px';
                    handle.style.right = '-5px';
                    handle.style.cursor = 'se-resize';
                    break;
            }
            
            bbox.appendChild(handle);
            this.makeResizable(handle, bbox, pos);
        });
    }

    makeDraggable(element) {
        let pos1 = 0, pos2 = 0, pos3 = 0, pos4 = 0;
        
        element.onmousedown = dragMouseDown;
        
        const self = this; // 保存this引用
        
        function dragMouseDown(e) {
            e.preventDefault();
            // 如果点击的是调整手柄，不进行拖动
            if (e.target.classList.contains('bbox-handle')) {
                return;
            }
            
            pos3 = e.clientX;
            pos4 = e.clientY;
            document.onmouseup = closeDragElement;
            document.onmousemove = elementDrag;
        }
        
        function elementDrag(e) {
            e.preventDefault();
            pos1 = pos3 - e.clientX;
            pos2 = pos4 - e.clientY;
            pos3 = e.clientX;
            pos4 = e.clientY;
            
            const container = document.getElementById('imageContainer');
            const imgElement = document.getElementById('editImage');
            const imgRect = imgElement.getBoundingClientRect();
            const containerRect = container.getBoundingClientRect();
            
            // 计算图片在容器内的偏移量
            const imgOffsetX = imgRect.left - containerRect.left;
            const imgOffsetY = imgRect.top - containerRect.top;
            
            let newTop = element.offsetTop - pos2;
            let newLeft = element.offsetLeft - pos1;
            
            // 限制在图片范围内 - 修复边界检查
            newTop = Math.max(
                imgOffsetY, // 不能超过图片顶部
                Math.min(
                    newTop, 
                    imgOffsetY + imgRect.height - element.offsetHeight // 不能超过图片底部
                )
            );
            
            newLeft = Math.max(
                imgOffsetX, // 不能超过图片左侧
                Math.min(
                    newLeft, 
                    imgOffsetX + imgRect.width - element.offsetWidth // 不能超过图片右侧
                )
            );
            
            element.style.top = newTop + 'px';
            element.style.left = newLeft + 'px';
            
            self.updateBboxValues();
        }
        
        function closeDragElement() {
            document.onmouseup = null;
            document.onmousemove = null;
        }
    }

    makeResizable(handle, bbox, position) {
        const self = this; // 保存this引用
        
        handle.onmousedown = function(e) {
            e.preventDefault();
            e.stopPropagation();
            
            const startX = e.clientX;
            const startY = e.clientY;
            const startWidth = parseInt(document.defaultView.getComputedStyle(bbox).width, 10);
            const startHeight = parseInt(document.defaultView.getComputedStyle(bbox).height, 10);
            const startLeft = parseInt(document.defaultView.getComputedStyle(bbox).left, 10);
            const startTop = parseInt(document.defaultView.getComputedStyle(bbox).top, 10);
            
            const container = document.getElementById('imageContainer');
            const imgElement = document.getElementById('editImage');
            const imgRect = imgElement.getBoundingClientRect();
            const containerRect = container.getBoundingClientRect();
            
            // 计算图片在容器内的偏移量
            const imgOffsetX = imgRect.left - containerRect.left;
            const imgOffsetY = imgRect.top - containerRect.top;
            
            document.onmousemove = resize;
            document.onmouseup = stopResize;
            
            function resize(e) {
                const deltaX = e.clientX - startX;
                const deltaY = e.clientY - startY;
                
                let newWidth = startWidth;
                let newHeight = startHeight;
                let newLeft = startLeft;
                let newTop = startTop;
                
                switch (position) {
                    case 'se': // 右下角
                        newWidth = Math.max(20, startWidth + deltaX);
                        newHeight = Math.max(20, startHeight + deltaY);
                        
                        // 限制不超过图片右边界和下边界
                        if (newLeft + newWidth > imgOffsetX + imgRect.width) {
                            newWidth = imgOffsetX + imgRect.width - newLeft;
                        }
                        if (newTop + newHeight > imgOffsetY + imgRect.height) {
                            newHeight = imgOffsetY + imgRect.height - newTop;
                        }
                        break;
                        
                    case 'sw': // 左下角
                        newWidth = Math.max(20, startWidth - deltaX);
                        newHeight = Math.max(20, startHeight + deltaY);
                        newLeft = startLeft + deltaX;
                        
                        // 限制不超过图片左边界和下边界
                        if (newLeft < imgOffsetX) {
                            newWidth = newWidth + (newLeft - imgOffsetX);
                            newLeft = imgOffsetX;
                        }
                        if (newTop + newHeight > imgOffsetY + imgRect.height) {
                            newHeight = imgOffsetY + imgRect.height - newTop;
                        }
                        break;
                        
                    case 'ne': // 右上角
                        newWidth = Math.max(20, startWidth + deltaX);
                        newHeight = Math.max(20, startHeight - deltaY);
                        newTop = startTop + deltaY;
                        
                        // 限制不超过图片右边界和上边界
                        if (newLeft + newWidth > imgOffsetX + imgRect.width) {
                            newWidth = imgOffsetX + imgRect.width - newLeft;
                        }
                        if (newTop < imgOffsetY) {
                            newHeight = newHeight + (newTop - imgOffsetY);
                            newTop = imgOffsetY;
                        }
                        break;
                        
                    case 'nw': // 左上角
                        newWidth = Math.max(20, startWidth - deltaX);
                        newHeight = Math.max(20, startHeight - deltaY);
                        newLeft = startLeft + deltaX;
                        newTop = startTop + deltaY;
                        
                        // 限制不超过图片左边界和上边界
                        if (newLeft < imgOffsetX) {
                            newWidth = newWidth + (newLeft - imgOffsetX);
                            newLeft = imgOffsetX;
                        }
                        if (newTop < imgOffsetY) {
                            newHeight = newHeight + (newTop - imgOffsetY);
                            newTop = imgOffsetY;
                        }
                        break;
                }
                
                // 确保最小尺寸
                newWidth = Math.max(20, newWidth);
                newHeight = Math.max(20, newHeight);
                
                bbox.style.width = newWidth + 'px';
                bbox.style.height = newHeight + 'px';
                bbox.style.left = newLeft + 'px';
                bbox.style.top = newTop + 'px';
                
                self.updateBboxValues();
            }
            
            function stopResize() {
                document.onmousemove = null;
                document.onmouseup = null;
            }
        };
    }

    updateBboxValues() {
        if (!this.currentBbox) return;
        
        const imgElement = document.getElementById('editImage');
        const imgRect = imgElement.getBoundingClientRect();
        const bboxRect = this.currentBbox.getBoundingClientRect();
        const containerRect = document.getElementById('imageContainer').getBoundingClientRect();
        
        // 计算相对于图片的位置和尺寸（归一化）
        const imgOffsetX = imgRect.left - containerRect.left;
        const imgOffsetY = imgRect.top - containerRect.top;
        
        const relativeX = (bboxRect.left - containerRect.left - imgOffsetX + bboxRect.width / 2) / imgRect.width;
        const relativeY = (bboxRect.top - containerRect.top - imgOffsetY + bboxRect.height / 2) / imgRect.height;
        const relativeWidth = bboxRect.width / imgRect.width;
        const relativeHeight = bboxRect.height / imgRect.height;
        
        // 更新显示值
        document.getElementById('xCenter').value = relativeX.toFixed(4);
        document.getElementById('yCenter').value = relativeY.toFixed(4);
        document.getElementById('bboxWidth').value = relativeWidth.toFixed(4);
        document.getElementById('bboxHeight').value = relativeHeight.toFixed(4);
        
        // 显示控制面板
        document.getElementById('bboxControls').style.display = 'block';
    }

    clearCurrentBbox() {
        if (this.currentBbox) {
            this.currentBbox.remove();
            this.currentBbox = null;
        }
        document.getElementById('bboxControls').style.display = 'none';
    }

    async saveAnnotation() {
        if (!this.currentBbox || !this.currentImageId) {
            alert('请先创建边界框');
            return;
        }
        
        // 获取类别ID
        const classIdInput = document.getElementById('classId');
        const classId = parseInt(classIdInput.value) || 0;
        
        // 验证类别ID是否为非负整数
        if (classId < 0) {
            alert('类别ID必须是非负整数');
            return;
        }
        
        const annotation = {
            x_center: parseFloat(document.getElementById('xCenter').value),
            y_center: parseFloat(document.getElementById('yCenter').value),
            width: parseFloat(document.getElementById('bboxWidth').value),
            height: parseFloat(document.getElementById('bboxHeight').value),
            class_id: classId  // 使用用户输入的类别ID
        };
        
        console.log('保存标注:', annotation);
        
        try {
            const response = await fetch(`/api/image/${this.currentImageId}/annotations`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(annotation)
            });
            
            const result = await response.json();
            
            if (result.success) {
                alert('标注保存成功！');
                this.clearCurrentBbox();
                await this.loadAnnotations();
                await this.loadAnnotationCounts();
            } else {
                alert('保存失败');
            }
        } catch (error) {
            console.error('保存标注失败:', error);
            alert('保存标注失败，请重试');
        }
    }

    async loadAnnotations() {
        if (!this.currentImageId) return;
        
        try {
            const response = await fetch(`/api/image/${this.currentImageId}/annotations`);
            this.annotations = await response.json();
            this.displayAnnotations();
        } catch (error) {
            console.error('加载标注失败:', error);
        }
    }

    displayAnnotations() {
        const container = document.getElementById('annotationsList');
        container.innerHTML = '';
        
        if (this.annotations.length === 0) {
            container.innerHTML = '<p class="text-muted">暂无标注</p>';
            return;
        }
        
        this.annotations.forEach(ann => {
            const div = document.createElement('div');
            div.className = 'annotation-item';
            // 如果有裁剪图片，显示预览
            let cropPreview = '';
            if (ann.crop_path) {
                const projectName = document.getElementById('projectName').value;
                const cropUrl = `/crops/${projectName}/${ann.crop_path.split('/').pop()}`;
                cropPreview = `
                    <div class="mt-2">
                        <small>裁剪区域:</small><br>
                        <img src="${cropUrl}" alt="裁剪预览" style="max-width: 100px; max-height: 100px; border: 1px solid #ddd;">
                    </div>
                `;
            }
            div.innerHTML = `
                <strong>类别 ${ann.class_id}</strong><br>
                位置: (${ann.x_center.toFixed(4)}, ${ann.y_center.toFixed(4)})<br>
                尺寸: ${ann.width.toFixed(4)} × ${ann.height.toFixed(4)}
                <button class="btn btn-sm btn-danger float-end delete-annotation" data-id="${ann.id}">删除</button>
            `;
            container.appendChild(div);
        });
        
        // 添加删除事件监听
        container.querySelectorAll('.delete-annotation').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const annotationId = e.target.dataset.id;
                await this.deleteAnnotation(annotationId);
            });
        });
    }

    async deleteAnnotation(annotationId) {
        if (!confirm('确定要删除这个标注吗？')) {
            return;
        }
        
        try {
            const response = await fetch(`/api/image/${this.currentImageId}/annotations?annotation_id=${annotationId}`, {
                method: 'DELETE'
            });
            
            const result = await response.json();
            
            if (result.success) {
                await this.loadAnnotations();
                await this.loadAnnotationCounts();
            }
        } catch (error) {
            console.error('删除标注失败:', error);
            alert('删除标注失败');
        }
    }

    async loadAnnotationCounts() {
        const projectId = document.getElementById('projectId').value;
        
        try {
            const imageItems = document.querySelectorAll('.image-item');
            
            for (const item of imageItems) {
                const imageId = item.dataset.imageId;
                const response = await fetch(`/api/image/${imageId}/annotations`);
                const annotations = await response.json();
                
                const badge = item.querySelector('.annotation-count');
                if (badge) {
                    badge.textContent = annotations.length;
                    badge.className = `badge ${annotations.length > 0 ? 'bg-success' : 'bg-secondary'} annotation-count`;
                }
            }
        } catch (error) {
            console.error('加载标注计数失败:', error);
        }
    }

    async exportCoco8() {
        const projectId = document.getElementById('projectId').value;
        
        if (!confirm('确定要导出为COCO8格式吗？')) {
            return;
        }
        
        try {
            const response = await fetch(`/export_coco8/${projectId}`);
            const result = await response.json();
            
            if (result.success) {
                alert(`导出成功！文件已保存到: ${result.export_path}`);
            } else {
                alert('导出失败，请重试');
            }
        } catch (error) {
            console.error('导出失败:', error);
            alert('导出失败，请重试');
        }
    }
}

// 确保在DOM完全加载后初始化
document.addEventListener('DOMContentLoaded', function() {
    console.log('DOM加载完成，初始化图片编辑器...');
    window.imageEditor = new ImageEditor();
});
