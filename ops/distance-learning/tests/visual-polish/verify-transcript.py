"""Check real printed pages, watermark placement and academic-content preservation."""
from pathlib import Path
import json,re,sys
import pymupdf as fitz
root=Path(sys.argv[1])if len(sys.argv)>1 else Path(__file__).parent
baseline=fitz.open(root/'transcript-baseline.pdf');candidate=fitz.open(root/'transcript-candidate.pdf')
assert len(candidate)==len(baseline)>=3
normal=lambda doc:re.sub(r'\s+',' ',''.join(page.get_text()for page in doc)).strip()
assert normal(candidate)==normal(baseline),'Printed academic content or pagination changed'
assert json.loads((root/'transcript-baseline-identity.json').read_text())==json.loads((root/'transcript-candidate-identity.json').read_text()),'Academic summary or digital identity changed'
checks=[]
for number,page in enumerate(candidate,1):
 marks=[x for x in page.get_image_info(hashes=True)if 375<x['bbox'][2]-x['bbox'][0]<390 and 375<x['bbox'][3]-x['bbox'][1]<390]
 assert len(marks)==1,f'Expected exactly one large school watermark on page {number}'
 bbox=marks[0]['bbox'];dx=(bbox[0]+bbox[2]-page.rect.width)/2;dy=(bbox[1]+bbox[3]-page.rect.height)/2
 # Chromium rounds CSS pixels when rasterizing the grayscale watermark (0.75 pt per pixel).
 assert abs(dx)<.75 and abs(dy)<.75,f'Watermark not centered on page {number}: {dx}, {dy}'
 text=page.get_text();assert 'ACADEMIC RECORD  /'in text or 'ACADEMIC RECORD /'in text
 for word in page.get_text('words'):
  assert word[0]>=0 and word[1]>=0 and word[2]<=page.rect.width+1 and word[3]<=page.rect.height+1,f'Text clipped on page {number}'
 checks.append({'page':number,'watermarks':len(marks),'centerOffsetPt':[round(dx,3),round(dy,3)],'pageSizePt':list(page.rect)[2:]})
 page.get_pixmap(matrix=fitz.Matrix(1.5,1.5),alpha=False).save(root/f'transcript-page-{number}.png')
result={'status':'PASS','pages':len(candidate),'academicContentUnchanged':True,'digitalIdentityAndAveragesUnchanged':True,'everyPageCentered':True,'checks':checks}
(root/'transcript-proof-results.json').write_text(json.dumps(result,indent=2))
print(json.dumps(result))
