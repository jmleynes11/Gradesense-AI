from pathlib import Path
from zipfile import ZipFile
from lxml import etree as E
from pypdf import PdfReader
import json, re, hashlib, datetime

root=Path(__file__).resolve().parents[2]
ev=root/'GRADESENSE_AI_TESTING_EVIDENCE'
out=root/'output/qa-report'
cases=json.loads((ev/'test-results.json').read_text())['results']
assert len(cases)==len({r['id'] for r in cases})==153
assert [sum(r['status']==s for r in cases) for s in ['PASS','FAIL','NOT TESTED']]==[134,8,11]
missing=[]
for r in cases:
    assert r['actual'] and r['expected']
    if r['status']!='NOT TESTED':
        refs=re.findall(r'[\w.-]+\.(?:png|json|log|xlsx|pdf)',r['evidence'])
        if not refs or any(not (ev/p).is_file() for p in refs):missing.append(r['id'])
assert not missing, missing
ns={'w':'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}
with ZipFile(root/'GRADESENSE_AI_SYSTEM_TESTING_REPORT.docx') as z:
    xml=z.read('word/document.xml')
    tree=E.fromstring(xml)
    text='\n'.join(tree.xpath('//w:t/text()',namespaces=ns))
    (out/'final-document-text.txt').write_text(text,encoding='utf-8')
    approval=tree.findall('.//w:body/w:tbl',ns)[23]
    assert len(approval.findall('w:tr',ns))==6
    for row in approval.findall('w:tr',ns)[1:]:
        assert not any(''.join(c.xpath('.//w:t/text()',namespaces=ns)).strip() for c in row.findall('w:tc',ns)[1:])
    with ZipFile(Path(r'C:\Users\jmley\Desktop\SYSTEM TESTING.docx')) as source:
        assert set(source.namelist())==set(z.namelist())
        assert all(source.read(n)==z.read(n) for n in source.namelist() if n!='word/document.xml')
    assert len(tree.findall('.//w:body/w:tbl',ns))==24
    assert len(tree.findall('.//w:sectPr',ns))==1
for r in cases:
    assert r['id'] in text
    assert r['id'] in (root/'GRADESENSE_AI_TEST_EXECUTION_RESULTS.md').read_text(encoding='utf-8')
assert '94.37%' in text and '134 / 142' in text
old=PdfReader(out/'report-expanded-final.pdf')
new=PdfReader(out/'report-final.pdf')
assert len(old.pages)==len(new.pages)==80
changed=[i+1 for i,(a,b) in enumerate(zip(old.pages,new.pages)) if a.extract_text()!=b.extract_text()]
assert changed==[6],changed
inventory=json.loads((ev/'source-inventory.json').read_text())
source_changes=[r['path'] for r in inventory if hashlib.sha256((root/r['path']).read_bytes()).hexdigest()!=r['sha256']]
assert not source_changes,source_changes
audit={'timestamp':datetime.datetime.now(datetime.timezone.utc).isoformat(),'caseIdsUnique':True,'planned':153,'executed':142,'pass':134,'fail':8,'notTested':11,'passRate':round(134/142*100,2),'allExecutedCasesReferenceExistingEvidence':True,'approvalFieldsBlank':True,'templatePackagePartsPreservedExceptDocumentXML':True,'templateTables':24,'landscapeSections':1,'renderedPages':80,'changedPagesAfterFinalWordingCorrection':changed,'sourceFilesCompared':len(inventory),'sourceFilesChangedSinceInspection':source_changes,'visualReview':'Pages 1–80 inspected; final methodology wording separately rendered and inspected.'}
(ev/'final-quality-audit.json').write_text(json.dumps(audit,indent=2),encoding='utf-8')
print(json.dumps(audit,indent=2))
