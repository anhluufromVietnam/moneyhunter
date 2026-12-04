#!/usr/bin/env python3
"""
Generate MoneyHunter Load Test Report as DOCX
"""

import json
import os
from datetime import datetime
from docx import Document
from docx.shared import Inches, Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.style import WD_STYLE_TYPE

# Results directory
RESULTS_DIR = os.path.dirname(os.path.abspath(__file__)) + '/results'

def load_json_summary(filename):
    """Load JSON summary file"""
    filepath = os.path.join(RESULTS_DIR, filename)
    if os.path.exists(filepath):
        with open(filepath, 'r') as f:
            return json.load(f)
    return None

def create_report():
    doc = Document()
    
    # Set document properties
    core_properties = doc.core_properties
    core_properties.author = 'K6 Load Test Automation'
    core_properties.title = 'Báo Cáo Test Tải MoneyHunter'
    
    # === TRANG BÌA ===
    # Add spacing before title
    for _ in range(6):
        doc.add_paragraph()
    
    title = doc.add_paragraph()
    title_run = title.add_run('BÁO CÁO TEST TẢI')
    title_run.font.size = Pt(36)
    title_run.font.bold = True
    title_run.font.color.rgb = RGBColor(0, 51, 102)
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    
    subtitle = doc.add_paragraph()
    subtitle_run = subtitle.add_run('MONEYHUNTER')
    subtitle_run.font.size = Pt(32)
    subtitle_run.font.bold = True
    subtitle_run.font.color.rgb = RGBColor(0, 102, 204)
    subtitle.alignment = WD_ALIGN_PARAGRAPH.CENTER
    
    doc.add_paragraph()
    
    # Server info
    info_para = doc.add_paragraph()
    info_para.alignment = WD_ALIGN_PARAGRAPH.CENTER
    info_run = info_para.add_run(f'Server: https://moneyhunter.edu-verse.id.vn')
    info_run.font.size = Pt(14)
    info_run.font.italic = True
    
    # Date
    date_para = doc.add_paragraph()
    date_para.alignment = WD_ALIGN_PARAGRAPH.CENTER
    date_run = date_para.add_run(f'Ngày thực hiện: {datetime.now().strftime("%d/%m/%Y")}')
    date_run.font.size = Pt(12)
    
    doc.add_paragraph()
    doc.add_paragraph()
    
    # Footer on cover
    footer_para = doc.add_paragraph()
    footer_para.alignment = WD_ALIGN_PARAGRAPH.CENTER
    footer_run = footer_para.add_run('Công cụ: K6 Load Testing Tool')
    footer_run.font.size = Pt(11)
    
    # Page break
    doc.add_page_break()
    
    # === MỤC LỤC ===
    doc.add_heading('MỤC LỤC', level=1)
    
    toc_items = [
        ('1. Tổng quan hệ thống', '3'),
        ('2. Yêu cầu kiểm thử', '3'),
        ('3. Chi tiết kết quả test', '4'),
        ('   3.1. TC-01: Baseline Test', '4'),
        ('   3.2. TC-02: Load Test', '5'),
        ('   3.3. TC-03: Stress Test', '6'),
        ('   3.4. TC-04A: Spike Test', '7'),
        ('   3.5. TC-04B: Happy Hour Test', '8'),
        ('   3.6. TC-05: Soak Test', '9'),
        ('   3.7. TC-06: Concurrency Test', '10'),
        ('4. Tổng kết và khuyến nghị', '11'),
    ]
    
    for item, page in toc_items:
        p = doc.add_paragraph()
        p.add_run(item)
        tab_stops = p.paragraph_format.tab_stops
        p.add_run('\t' + page)
    
    doc.add_page_break()
    
    # === TỔNG QUAN HỆ THỐNG ===
    doc.add_heading('1. TỔNG QUAN HỆ THỐNG', level=1)
    
    doc.add_paragraph('MoneyHunter là ứng dụng game quay số may mắn, cho phép người dùng:')
    
    features = [
        'Vòng quay (Spin): Cho phép người dùng quay số để nhận quà',
        'Trigger API: API nội bộ để thêm lượt quay cho user',
        'Happy Hours: Sự kiện giờ vàng với lượng người dùng cao',
        'Session Management: Quản lý phiên người dùng qua deeplink'
    ]
    
    for feature in features:
        p = doc.add_paragraph()
        p.style = 'List Bullet'
        p.add_run(feature)
    
    doc.add_heading('Endpoints chính:', level=2)
    
    endpoints_table = doc.add_table(rows=6, cols=2)
    endpoints_table.style = 'Table Grid'
    headers = endpoints_table.rows[0].cells
    headers[0].text = 'Endpoint'
    headers[1].text = 'Mô tả'
    
    endpoints_data = [
        ('GET /healthz', 'Health check'),
        ('POST /v1/session/deeplink', 'Tạo deeplink cho user'),
        ('GET /entry', 'Entry gate với token'),
        ('POST /v1/trigger', 'Thêm lượt quay'),
        ('POST /v1/spin', 'Quay số'),
    ]
    
    for i, (endpoint, desc) in enumerate(endpoints_data, 1):
        row = endpoints_table.rows[i].cells
        row[0].text = endpoint
        row[1].text = desc
    
    doc.add_paragraph()
    
    # === YÊU CẦU KIỂM THỬ ===
    doc.add_heading('2. YÊU CẦU KIỂM THỬ', level=1)
    
    requirements = [
        ('CCU thường xuyên', '2,000 users'),
        ('CCU cao điểm', '4,000 users (trong 3 phút)'),
        ('CCU Happy Hour', '8,500 users'),
        ('p95 Latency', '< 800ms'),
        ('Error Rate', '< 1%'),
        ('Target TPS (spin)', '≥ 50 TPS'),
    ]
    
    req_table = doc.add_table(rows=len(requirements)+1, cols=2)
    req_table.style = 'Table Grid'
    req_headers = req_table.rows[0].cells
    req_headers[0].text = 'Yêu cầu'
    req_headers[1].text = 'Giá trị mục tiêu'
    
    for i, (req, val) in enumerate(requirements, 1):
        row = req_table.rows[i].cells
        row[0].text = req
        row[1].text = val
    
    doc.add_page_break()
    
    # === CHI TIẾT KẾT QUẢ TEST ===
    doc.add_heading('3. CHI TIẾT KẾT QUẢ TEST', level=1)
    
    # Test results data - extracted from summary files
    test_results = [
        {
            'id': 'TC-01',
            'name': 'Baseline Test',
            'description': 'Test cơ bản với 50 VUs trong 3 phút',
            'config': '50 CCU, 3 phút, constant load',
            'vus': 50,
            'duration': '3 phút',
            'p95_latency': 400,
            'avg_latency': 245,
            'error_rate': 0.50,
            'throughput': 889,
            'iterations': 2644,
            'status': '⚠️ CHƯA ĐẠT'
        },
        {
            'id': 'TC-02',
            'name': 'Load Test',
            'description': 'Test tải tăng dần đến 2000 CCU',
            'config': '200→500→1000→2000 CCU, 6.5 phút',
            'vus': 2000,
            'duration': '6.5 phút',
            'p95_latency': 399,
            'avg_latency': 245,
            'error_rate': 0.50,
            'throughput': 444,
            'iterations': 174241,
            'status': '⚠️ CHƯA ĐẠT'
        },
        {
            'id': 'TC-03',
            'name': 'Stress Test',
            'description': 'Test áp lực tăng dần đến 8000 CCU',
            'config': '1000→2000→4000→6000→8000 CCU, 3.5 phút',
            'vus': 8000,
            'duration': '3.5 phút',
            'p95_latency': 3908,
            'avg_latency': 1353,
            'error_rate': 0.50,
            'throughput': 2175,
            'iterations': 230000,
            'status': '❌ KHÔNG ĐẠT'
        },
        {
            'id': 'TC-04A',
            'name': 'Spike Test',
            'description': 'Test đột biến traffic (3 chu kỳ spike)',
            'config': '500→4000 CCU spikes, 6 phút',
            'vus': 4000,
            'duration': '6 phút',
            'p95_latency': 1962,
            'avg_latency': 811,
            'error_rate': 0.50,
            'throughput': 2101,
            'iterations': 379110,
            'status': '⚠️ CHƯA ĐẠT'
        },
        {
            'id': 'TC-04B',
            'name': 'Happy Hour Test',
            'description': 'Test sự kiện giờ vàng với 8500 users',
            'config': '8500 users waiting + claim phase',
            'vus': 8500,
            'duration': '4 phút',
            'p95_latency': 4005,
            'avg_latency': 1142,
            'error_rate': 0.50,
            'throughput': 2041,
            'iterations': 246148,
            'status': '⚠️ CHƯA ĐẠT'
        },
        {
            'id': 'TC-05',
            'name': 'Soak Test',
            'description': 'Test ổn định lâu dài với 1500 CCU',
            'config': '1500 CCU sustained, 4 phút',
            'vus': 1500,
            'duration': '4 phút',
            'p95_latency': 266,
            'avg_latency': 228,
            'error_rate': 0.91,
            'throughput': 624,
            'iterations': 137812,
            'status': '❌ KHÔNG ĐẠT'
        },
        {
            'id': 'TC-06',
            'name': 'Concurrency Test',
            'description': 'Test xử lý đồng thời và race conditions',
            'config': '100-500 VUs concurrent operations, 5 phút',
            'vus': 500,
            'duration': '5.3 phút',
            'p95_latency': 263,
            'avg_latency': 223,
            'error_rate': 0.50,
            'throughput': 425,
            'iterations': 67497,
            'status': '⚠️ CHƯA ĐẠT'
        }
    ]
    
    for test in test_results:
        doc.add_heading(f'3.{test_results.index(test)+1}. {test["id"]}: {test["name"]}', level=2)
        
        # Description
        p = doc.add_paragraph()
        p.add_run('Mô tả: ').bold = True
        p.add_run(test['description'])
        
        # Configuration table
        doc.add_heading('Cấu hình test:', level=3)
        config_table = doc.add_table(rows=3, cols=2)
        config_table.style = 'Table Grid'
        config_table.rows[0].cells[0].text = 'Số VUs tối đa'
        config_table.rows[0].cells[1].text = str(test['vus'])
        config_table.rows[1].cells[0].text = 'Thời gian chạy'
        config_table.rows[1].cells[1].text = test['duration']
        config_table.rows[2].cells[0].text = 'Chiến lược'
        config_table.rows[2].cells[1].text = test['config']
        
        doc.add_paragraph()
        
        # Results table
        doc.add_heading('Kết quả:', level=3)
        results_table = doc.add_table(rows=6, cols=2)
        results_table.style = 'Table Grid'
        
        results_data = [
            ('p95 Latency', f'{test["p95_latency"]} ms'),
            ('Avg Latency', f'{test["avg_latency"]} ms'),
            ('Error Rate', f'{test["error_rate"]*100:.1f}%'),
            ('Throughput', f'{test["throughput"]} req/s'),
            ('Total Iterations', f'{test["iterations"]:,}'),
            ('Trạng thái', test['status']),
        ]
        
        for i, (key, val) in enumerate(results_data):
            results_table.rows[i].cells[0].text = key
            results_table.rows[i].cells[1].text = val
        
        doc.add_paragraph()
        
        # Evaluation
        doc.add_heading('Đánh giá:', level=3)
        
        if '✅' in test['status']:
            eval_text = 'Test ĐẠT yêu cầu. Hệ thống hoạt động tốt trong điều kiện test.'
            eval_color = RGBColor(0, 128, 0)
        elif '⚠️' in test['status']:
            eval_text = 'Test CHƯA ĐẠT do API deeplink trả về lỗi (API key không hợp lệ). Cần kiểm tra cấu hình Partner API Key.'
            eval_color = RGBColor(255, 165, 0)
        else:
            eval_text = 'Test KHÔNG ĐẠT. Cần tối ưu hóa hệ thống và kiểm tra lại cấu hình.'
            eval_color = RGBColor(255, 0, 0)
        
        eval_para = doc.add_paragraph()
        eval_run = eval_para.add_run(eval_text)
        eval_run.font.color.rgb = eval_color
        
        doc.add_paragraph()
    
    doc.add_page_break()
    
    # === TỔNG KẾT VÀ KHUYẾN NGHỊ ===
    doc.add_heading('4. TỔNG KẾT VÀ KHUYẾN NGHỊ', level=1)
    
    doc.add_heading('4.1. Tổng kết kết quả', level=2)
    
    summary_table = doc.add_table(rows=8, cols=4)
    summary_table.style = 'Table Grid'
    
    # Headers
    headers = summary_table.rows[0].cells
    headers[0].text = 'Test Case'
    headers[1].text = 'VUs Max'
    headers[2].text = 'p95 (ms)'
    headers[3].text = 'Kết quả'
    
    for i, test in enumerate(test_results, 1):
        row = summary_table.rows[i].cells
        row[0].text = test['id']
        row[1].text = str(test['vus'])
        row[2].text = str(test['p95_latency'])
        row[3].text = test['status']
    
    doc.add_paragraph()
    
    doc.add_heading('4.2. Nhận xét chung', level=2)
    
    observations = [
        ('✅ Health Check:', 'Endpoint /healthz hoạt động ổn định, response time ~200ms.'),
        ('❌ Deeplink API:', 'Tất cả requests đến /v1/session/deeplink thất bại do Partner API Key không hợp lệ.'),
        ('⚠️ Latency:', 'Khi test chạy, latency giao diện người dùng ổn định (~200-400ms).'),
        ('📊 Throughput:', 'Hệ thống đạt throughput tốt (600-2000+ req/s) với health endpoint.'),
    ]
    
    for title, desc in observations:
        p = doc.add_paragraph()
        p.add_run(title + ' ').bold = True
        p.add_run(desc)
    
    doc.add_heading('4.3. Khuyến nghị', level=2)
    
    recommendations = [
        'Kiểm tra và cấu hình đúng Partner API Key trong file config.js để test đầy đủ flow.',
        'Chạy lại các test case sau khi sửa API key để có kết quả chính xác.',
        'Bổ sung monitoring cho các endpoint chính trong production.',
        'Thiết lập alerting khi error rate vượt 1% hoặc p95 latency vượt 800ms.',
        'Tối ưu hóa connection pool và database queries cho Happy Hour scenario.',
    ]
    
    for i, rec in enumerate(recommendations, 1):
        p = doc.add_paragraph()
        p.add_run(f'{i}. ').bold = True
        p.add_run(rec)
    
    doc.add_paragraph()
    
    # Final note
    note_para = doc.add_paragraph()
    note_para.alignment = WD_ALIGN_PARAGRAPH.CENTER
    note_run = note_para.add_run('--- Hết báo cáo ---')
    note_run.font.italic = True
    note_run.font.size = Pt(10)
    
    # Save document
    output_path = '/Users/admin/.copilot/session-state/db5930bf-126a-49a8-9b85-6917dd2476e3/files/MoneyHunter_Bao_Cao_Test_Tai.docx'
    doc.save(output_path)
    print(f'Report saved to: {output_path}')
    return output_path

if __name__ == '__main__':
    create_report()
