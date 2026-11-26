import json
from pathlib import Path
root = Path(__file__).resolve().parents[1]
courses = []
for path in sorted((root / 'courses').glob('*.json')):
    c = json.loads(path.read_text(encoding='utf-8'))
    courses.append({'id':path.stem,'title':c['meta']['title'],'units':len(c['units']),'words':len(c['vocab']),'audio':bool(c['meta'].get('audioUrl'))})
(root/'catalog.json').write_text(json.dumps(courses,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
