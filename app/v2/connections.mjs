export function distanceMeters(a,b) {
  const radians=n=>n*Math.PI/180;
  const dLat=radians(b[1]-a[1]),dLon=radians(b[0]-a[0]);
  const h=Math.sin(dLat/2)**2+Math.cos(radians(a[1]))*Math.cos(radians(b[1]))*Math.sin(dLon/2)**2;
  return 12_742_008.8*Math.asin(Math.sqrt(Math.min(1,h)));
}

export function corridorMetrics(geometry) {
  const points=geometry?.coordinates;
  if(geometry?.type!=='LineString'||!Array.isArray(points)||points.length<2||points.length>10000||
    points.some(p=>!Array.isArray(p)||![2,3].includes(p.length)||!p.every(Number.isFinite)||
      Math.abs(p[0])>180||Math.abs(p[1])>90))throw Error('Use a WGS84 GeoJSON LineString of 2–10,000 valid positions.');
  const profile=[];
  let length=0,maxSlope=0,climb=0;
  const hasZ=points.every(p=>p.length===3);
  for(const [i,point] of points.entries()){
    if(i){
      const previous=points[i-1],distance=distanceMeters(previous,point);
      length+=distance;
      if(hasZ&&distance>0){
        const change=point[2]-previous[2];
        climb+=Math.max(0,change);
        maxSlope=Math.max(maxSlope,100*Math.abs(change)/distance);
      }
      if(hasZ&&distance===0&&point[2]!==previous[2])throw Error('Elevation changes at the same horizontal position.');
    }
    if(hasZ)profile.push([length,point[2]]);
  }
  if(length===0)throw Error('Corridor must have a nonzero length.');
  return {length,miles:length/1609.344,maxSlope:hasZ?maxSlope:null,climb:hasZ?climb:null,profile};
}

export function corridorFeature(record) {
  return {type:'Feature',geometry:record.geometry,properties:{
    id:record.id,origin:record.origin,receiver:record.receiver,name:record.name,source:record.source,
    date:record.date,elevationBasis:record.elevationBasis,notes:record.notes,cost:record.cost,review:'user reviewed',
  }};
}
