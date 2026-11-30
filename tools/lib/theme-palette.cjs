// Extract visual declarations while retaining responsive scopes and semantic colors.
function paletteRules(source, options = {}){
 source=source.replace(/\/\*[\s\S]*?\*\//g,'');let output='',cursor=0;
 while(cursor<source.length){
  const start=source.indexOf('{',cursor);if(start<0)break;
  const selector=source.slice(cursor,start).trim();let depth=1,end=start+1;
  for(;end<source.length&&depth;end++){if(source[end]==='{')depth++;if(source[end]==='}')depth--;}
  const body=source.slice(start+1,end-1);cursor=end;
  if(selector.startsWith('@')){
   if(options.screenOnly && /\bprint\b/.test(selector))continue;
   if(/^@(media|supports|container)\b/.test(selector)){const nested=paletteRules(body, options);if(nested)output+=selector+' {\n'+nested+'}\n';}
   continue;
  }
  // Status/priority colors carry meaning and retain their original palette.
  if((options.skipSelector || /ts-status-badge|ts-ticket-card--status|priority|splash|boot/).test(selector))continue;
  const declarations=body.split(';').map(s=>s.trim()).filter(d=>{
   const colon=d.indexOf(':');if(colon<0)return false;
   const prop=d.slice(0,colon),value=d.slice(colon+1);
   return /^(--|color$|background|border|box-shadow$|text-shadow$|outline|fill$|stroke$)/.test(prop)&&/(#[\da-f]{3}|rgba?\(|var\(|transparent|white|black)/i.test(value);
  });
  if(declarations.length)output+=selector+' {\n  '+declarations.join(';\n  ')+';\n}\n';
 }
 return output;
}

module.exports = { paletteRules };
