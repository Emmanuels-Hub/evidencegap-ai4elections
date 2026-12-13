#!/usr/bin/env python3
"""Validate document package structure and deterministic fixture invariants, not the app."""
from pathlib import Path
import json, re, sys
root=Path(__file__).resolve().parents[1]
errors=[]
required=['CLAUDE.md','AGENTS.md','ROADMAP.md','STATUS.md','docs/PRD.md','docs/DOMAIN.md','docs/API_CONTRACT.md','docs/DATA_MODEL.md','docs/SECURITY.md','docs/EVALUATION.md','design/prototype.html','design/architecture.svg','design/tokens.json','schemas/assessment.schema.json']
for f in required:
 if not (root/f).is_file(): errors.append('Missing '+f)
for p in root.rglob('*.json'):
 try: json.loads(p.read_text())
 except Exception as e: errors.append(str(p)+': '+str(e))
for p in root.rglob('*.md'):
 if p.name=='EvidenceGap_Handbook.md': continue
 for target in re.findall(r'\]\(([^)]+)\)',p.read_text()):
  if '://' in target or target.startswith('#'): continue
  target=target.split('#')[0]
  if target and not (p.parent/target).exists(): errors.append(f'Broken link {p.relative_to(root)} -> {target}')
skills=list((root/'.claude/skills').glob('*/SKILL.md'))
if len(skills)!=5: errors.append('Expected five project skills')
for p in skills:
 s=p.read_text()
 if not s.startswith('---\n') or '\ndescription: ' not in s: errors.append('Invalid skill frontmatter '+str(p))
 if '\nname: '+p.parent.name+'\n' not in s: errors.append('Skill name mismatch '+str(p))
scenario=json.loads((root/'fixtures/scenario.json').read_text())
slots=scenario['expected_slots']; evidence=scenario['evidence']
expected={s['location_id'] for s in slots if s['applicable']}
received={e['location_id'] for e in evidence if e['claim_confirmed'] and e['eligibility']=='active'}
assert len(expected)==40 and len(received & expected)==28 and len(expected-received)==12
assert 100*len(received & expected)/len(expected)==70
assert len({s['id'] for s in slots})==len(slots)
assert len({e['id'] for e in evidence})==len(evidence)
try:
 import jsonschema
 jsonschema.Draft202012Validator.check_schema(json.loads((root/'schemas/assessment.schema.json').read_text()))
except ImportError: print('Optional jsonschema unavailable: JSON syntax checked; schema semantics not checked.')
except Exception as e: errors.append('Schema invalid: '+str(e))
if errors:
 print('\n'.join(errors));sys.exit(1)
print('PASS: required files, JSON, relative links, five skill definitions and 40-location fixture invariants.')
print('Application tests and live model evaluations have NOT been run; application is not implemented.')
