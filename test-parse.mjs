import { preprocessWhatsApp } from './src/lib/rca/whatsappPreprocess.ts';
import { parseRcaTextFull } from './src/lib/rca/textParser.ts';

const sample = '7*4G sites, impacted by Gboko-BN0016, NS0024-B 0040 BB DEG not pushing due to MW link degradation between BN0016-BN0017 due low RSL, FME unable to aligned the link due to Bee infestation on tower for 60min';

const pre = preprocessWhatsApp(sample);
console.log('=== Preprocessed ===');
console.log(JSON.stringify(pre.cleaned));
console.log('Changes:', pre.changes);

const parsed = parseRcaTextFull(pre.cleaned);
console.log('\n=== Parsed events ===');
parsed.events.forEach(e => console.log(e.site_id, e.duration_mins, e.description));
