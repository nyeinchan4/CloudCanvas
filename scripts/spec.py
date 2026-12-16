"""Generate offline validation rules from @aws-cdk/aws-service-spec 0.1.242 db.json.gz."""
import gzip,json,sys
schema=json.load(gzip.open(sys.argv[1]))['schema']
def kind(t):
 k=t['type']
 if k=='ref':return '@'+t['reference']['$ref']
 if k in ['array','map']:return ('[' if k=='array' else '{')+kind(t['element'])
 if k=='union':return 'any'
 return k
def props(e):
 return {k:('!' if p.get('required') else '')+kind(p['type']) for k,p in e.get('properties',{}).items()}
rules={r['cloudFormationType']:props(r) for r in schema['resource']['entities']}
for r in schema['typeDefinition']['entities']:rules['@'+r['$id']]=props(r)
with open('schema.json','w') as f:json.dump(rules,f,separators=(',',':'))
