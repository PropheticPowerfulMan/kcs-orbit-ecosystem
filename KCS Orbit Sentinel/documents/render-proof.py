from pathlib import Path
import subprocess,json,math,re
from PIL import Image,ImageDraw
out=Path('/out');docs=Path('/documents');proof=out/'document-proof';proof.mkdir(exist_ok=True)
results=[]
for f in sorted(docs.glob('*.pdf')):
    info=subprocess.run(['pdfinfo',str(f)],capture_output=True,text=True,check=True).stdout
    txt=subprocess.run(['pdftotext',str(f),'-'],capture_output=True,text=True,check=True).stdout
    assert 'KINSHASA' in txt and 'STAGING' in txt
    subprocess.run(['pdftoppm','-jpeg','-scale-to','1000','-r','80',str(f),str(proof/f.stem)],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE)
    imgs=sorted(p for p in proof.glob(f.stem+'-*.jpg') if p.stem.rsplit('-',1)[-1].isdigit())
    assert len(imgs)==int(re.search(r'^Pages:\s+(\d+)',info,re.M).group(1))
    sheet=Image.new('RGB',(900,math.ceil(len(imgs)/3)*460),'#dddfe3');d=ImageDraw.Draw(sheet)
    for n,p in enumerate(imgs):
        im=Image.open(p);im.thumbnail((290,420));x=(n%3)*300;y=(n//3)*460;sheet.paste(im,(x,y+20));d.text((x+5,y+4),p.name,fill='black')
    sheet.save(proof/(f.stem+'-contact.jpg'),quality=92)
    results.append({'file':f.name,'pages':len(imgs),'bytes':f.stat().st_size,'textCharacters':len(txt)})
(out/'document-proof.json').write_text(json.dumps(results,indent=2));print(json.dumps(results))
