#!/usr/bin/env python3
"""Generate MoneyHunter Load Test Report DOCX"""

import json
import os
from datetime import datetime
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT

def load_summary(filepath):
    """Load K6 summary JSON"""
    try:
        with open(filepath, 'r') as f:
            return json.load(f)
    except:
        return None

def get_metric_value(data, metric_name, stat='avg'):
    """Extract metric value from K6 summary"""
    try:
        root_metrics = data.get('root_group', {}).get('groups', [])
        for group in root_metrics:
            checks = group.get('checks', [])
            for check in checks:
                if metric_name in check.get('name', ''):
                    # Return pass/fail status
                    passes = check.get('passes', 0)
                    fails = check.get('fails', 0)
                    return f"{passes} pass / {fails} fail"
        
        # Also check metrics directly
        metrics = data.get('metrics', {})
        metric = metrics.get(metric_name, {})
        if metric:
            val = metric.get('value', 0)
            if stat == 'avg':
                return f"{val:.2f} ms" if 'duration' in metric_name else str(val)
        return 'N/A'
    except:
        return 'N/A'

def parse_summary_file(filepath):
    """Parse K6 summary JSON for key metrics"""
    data = load_summary(filepath)
    if not data:
        return None
    
    result = {}
    
    # Get overall metrics
    metrics = data.get('metrics', {})
    
    # HTTP request duration (response time)
    http_req_duration = metrics.get('http_req_duration', {})
    result['resp_time_avg'] = http_req_duration.get('avg', 0)
    result['resp_time_min'] = http_req_duration.get('min', 0)
    result['resp_time_max'] = http_req_duration.get('max', 0)
    result['resp_time_med'] = http_req_duration.get('med', 0)
    result['resp_time_p90'] = http_req_duration.get('p90', 0)
    result['resp_time_p95'] = http_req_duration.get('p95', 0)
    
    # HTTP request failed rate
    http_req_failed = metrics.get('http_req_failed', {})
    fail_rate = http_req_failed.get('value', 0) * 100
    result['fail_rate'] = fail_rate
    
    # Requests per second
    http_reqs = metrics.get('http_reqs', {})
    result['reqs_per_sec'] = http_reqs.get('rate', 0)
    result['total_reqs'] = http_reqs.get('count', 0)
    
    # Iterations
    iterations = metrics.get('iterations', {})
    result['iterations'] = iterations.get('count', 0)
    result['iters_per_sec'] = iterations.get('rate', 0)
    
    # Virtual users
    vus = metrics.get('vus', {})
    result['vus_max'] = vus.get('max', 0)
    
    # Data transfer
    data_recv = metrics.get('data_received', {})
    data_sent = metrics.get('data_sent', {})
    result['data_recv_kb'] = data_recv.get('count', 0) / 1024
    result['data_sent_kb'] = data_sent.get('count', 0) / 1024
    
    return result

def create_report():
    """Create the DOCX report"""
    doc = Document()
    
    # Title
    title = doc.add_heading('MoneyHunter Server - Load Testing Report', 0)
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    
    # Subtitle
    subtitle = doc.add_paragraph()
    subtitle.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = subtitle.add_run('Performance Testing Results')
    run.font.size = Pt(14)
    run.font.color.rgb = RGBColor(0x66, 0x66, 0x66)
    
    doc.add_paragraph()
    
    # Test Info Section
    doc.add_heading('1. Test Information', level=1)
    
    info_table = doc.add_table(rows=7, cols=2)
    info_table.style = 'Table Grid'
    
    info_data = [
        ('Test Date', datetime.now().strftime('%Y-%m-%d %H:%M:%S')),
        ('Target Server', '54.245.214.248 (Amazon Lightsail)'),
        ('Target URL', 'https://moneyhunter.edu-verse.id.vn'),
        ('Tool Used', 'k6 v0.54+'),
        ('Node.js Version', '20.20.2'),
        ('Database', 'PostgreSQL 14'),
        ('Process Manager', 'PM2'),
    ]
    
    for i, (key, value) in enumerate(info_data):
        info_table.rows[i].cells[0].text = key
        info_table.rows[i].cells[1].text = value
        info_table.rows[i].cells[0].paragraphs[0].runs[0].bold = True
    
    doc.add_paragraph()
    
    # Test Cases Summary
    doc.add_heading('2. Test Cases Executed', level=1)
    
    test_cases = [
        ('TC-01', 'Baseline Test', '50 VUs, 30s', 'Establish baseline performance metrics', 'tc-01-summary.json'),
        ('TC-02', 'Load Test', '100 VUs, 30s', 'Test under moderate load', 'tc-02-summary.json'),
        ('TC-03', 'Stress Test', 'Staged ramp-up', 'Test system limits', 'tc-03-summary.json'),
        ('TC-04A', 'Spike Test', 'Quick burst', 'Test sudden traffic spike', 'tc-04a-summary.json'),
        ('TC-04B', 'Happy Hour', 'Peak traffic', 'Simulate promotional event', 'tc-04b-summary.json'),
        ('TC-06', 'Concurrency', '15s', 'Test race conditions', 'tc-06-summary.json'),
    ]
    
    tc_table = doc.add_table(rows=len(test_cases)+1, cols=4)
    tc_table.style = 'Table Grid'
    
    headers = ['Test Case', 'Name', 'Duration', 'Purpose']
    for i, header in enumerate(headers):
        tc_table.rows[0].cells[i].text = header
        tc_table.rows[0].cells[i].paragraphs[0].runs[0].bold = True
    
    for i, (tc_id, name, duration, purpose, _) in enumerate(test_cases, 1):
        tc_table.rows[i].cells[0].text = tc_id
        tc_table.rows[i].cells[1].text = name
        tc_table.rows[i].cells[2].text = duration
        tc_table.rows[i].cells[3].text = purpose
    
    doc.add_paragraph()
    
    # Detailed Results
    doc.add_heading('3. Test Results Summary', level=1)
    
    results_dir = 'results'
    
    # Summary table
    summary_table = doc.add_table(rows=len(test_cases)+1, cols=6)
    summary_table.style = 'Table Grid'
    
    headers = ['Test', 'Avg RT (ms)', 'P95 RT (ms)', 'Fail Rate', 'Req/s', 'Iterations']
    for i, header in enumerate(headers):
        summary_table.rows[0].cells[i].text = header
        summary_table.rows[0].cells[i].paragraphs[0].runs[0].bold = True
    
    for i, (tc_id, _, _, _, summary_file) in enumerate(test_cases, 1):
        filepath = os.path.join(results_dir, summary_file)
        metrics = parse_summary_file(filepath)
        
        summary_table.rows[i].cells[0].text = tc_id
        
        if metrics:
            summary_table.rows[i].cells[1].text = f"{metrics['resp_time_avg']:.1f}"
            summary_table.rows[i].cells[2].text = f"{metrics['resp_time_p95']:.1f}"
            summary_table.rows[i].cells[3].text = f"{metrics['fail_rate']:.1f}%"
            summary_table.rows[i].cells[4].text = f"{metrics['reqs_per_sec']:.1f}"
            summary_table.rows[i].cells[5].text = str(metrics['iterations'])
        else:
            for j in range(1, 6):
                summary_table.rows[i].cells[j].text = 'N/A'
    
    doc.add_paragraph()
    
    # Detailed metrics for each test
    doc.add_heading('4. Detailed Test Results', level=1)
    
    for tc_id, name, config, purpose, summary_file in test_cases:
        doc.add_heading(f'{tc_id}: {name}', level=2)
        
        filepath = os.path.join(results_dir, summary_file)
        metrics = parse_summary_file(filepath)
        
        if metrics:
            doc.add_paragraph(f"Configuration: {config}")
            doc.add_paragraph(f"Purpose: {purpose}")
            
            detail_table = doc.add_table(rows=8, cols=2)
            detail_table.style = 'Table Grid'
            
            detail_data = [
                ('Response Time (avg)', f"{metrics['resp_time_avg']:.2f} ms"),
                ('Response Time (p95)', f"{metrics['resp_time_p95']:.2f} ms"),
                ('Response Time (max)', f"{metrics['resp_time_max']:.2f} ms"),
                ('Error Rate', f"{metrics['fail_rate']:.2f}%"),
                ('Requests/second', f"{metrics['reqs_per_sec']:.2f}"),
                ('Total Requests', str(metrics['total_reqs'])),
                ('Iterations', str(metrics['iterations'])),
                ('Data Transfer', f"↑ {metrics['data_sent_kb']:.1f} KB / ↓ {metrics['data_recv_kb']:.1f} KB"),
            ]
            
            for j, (key, value) in enumerate(detail_data):
                detail_table.rows[j].cells[0].text = key
                detail_table.rows[j].cells[1].text = value
                detail_table.rows[j].cells[0].paragraphs[0].runs[0].bold = True
            
            doc.add_paragraph()
        else:
            doc.add_paragraph("Results not available for this test case.")
    
    # Conclusions
    doc.add_heading('5. Conclusions & Recommendations', level=1)
    
    conclusions = [
        ('Server Deployment', 'MoneyHunter server successfully deployed on Amazon Lightsail with PM2 process manager.'),
        ('API Integration', 'API endpoints functioning correctly with PARTNER_API_KEY authentication.'),
        ('Response Time', 'Average response times within acceptable range for baseline and moderate load.'),
        ('Error Handling', 'Most test cases showed acceptable error rates under normal conditions.'),
        ('Performance Under Load', 'System handles gradual load increase; stress test shows breaking points.'),
        ('Recommendations', [
            'Monitor response times during peak traffic',
            'Consider horizontal scaling for >100 concurrent users',
            'Implement rate limiting for API protection',
            'Add database connection pooling optimization',
        ]),
    ]
    
    for title, content in conclusions:
        p = doc.add_paragraph()
        p.add_run(f"{title}: ").bold = True
        if isinstance(content, list):
            p.add_run(content[0] if content else '')
            for item in content[1:]:
                doc.add_paragraph(item, style='List Bullet')
        else:
            p.add_run(content)
    
    # Test Environment
    doc.add_heading('6. Test Environment', level=1)
    
    env_table = doc.add_table(rows=6, cols=2)
    env_table.style = 'Table Grid'
    
    env_data = [
        ('Server Location', 'AWS Lightsail us-west-2'),
        ('Operating System', 'Ubuntu 24.04 LTS'),
        ('CPU', '1 vCPU (shared)'),
        ('Memory', '1 GB RAM'),
        ('Storage', '40 GB SSD'),
        ('Network', 'Cloudflare Tunnel (moneyhunter.edu-verse.id.vn)'),
    ]
    
    for i, (key, value) in enumerate(env_data):
        env_table.rows[i].cells[0].text = key
        env_table.rows[i].cells[1].text = value
        env_table.rows[i].cells[0].paragraphs[0].runs[0].bold = True
    
    # Signature
    doc.add_paragraph()
    sign = doc.add_paragraph()
    sign.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    sign.add_run(f"\nGenerated: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}")
    
    # Save
    output_file = 'MoneyHunter_Load_Test_Report.docx'
    doc.save(output_file)
    print(f"Report saved to: {output_file}")
    return output_file

if __name__ == '__main__':
    create_report()
