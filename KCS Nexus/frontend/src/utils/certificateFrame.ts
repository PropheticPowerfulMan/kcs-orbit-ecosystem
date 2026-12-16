// Landscape A4 points. Paths are shared by the print view and PDFKit.
export const pageWidth = 841.89, pageHeight = 595.28
export const gold = '#aa7626', gilt = '#c1984a', navy = '#112f43'
export function frame(ink: string) {
  const shapes: {d:string;fill?:string;stroke?:string;line:number;matrix:number[]}[] = []
  const w=pageWidth, h=pageHeight, c=w/2
  let matrix=[1,0,0,1,0,0]
  const draw=(d:string,fill?:string,stroke?:string,line=0.65)=>shapes.push({d,fill,stroke,line,matrix})
  const line=(d:string,color=gilt,size=0.65)=>draw(d,undefined,color,size)
  const tile=(x:number,y:number,r:number,color=gold)=>draw('M'+x+' '+(y-r)+'l'+r+' '+r+' -'+r+' '+r+' -'+r+' -'+r+'Z',color)
  for(const [m,pen,size] of [[18,ink,1.9],[22,gilt,.8],[29,gilt,.65],[32,gilt,.32]] as const) {
    const a=m+28,b=w-m,d=h-m
    line('M'+a+' '+m+' H'+(w-a)+' L'+b+' '+a+' V'+(h-a)+' L'+(w-a)+' '+d+' H'+a+' L'+m+' '+(h-a)+' V'+a+' Z',pen,size)
  }
  for (const x of [1,-1]) for (const y of [1,-1]){
    matrix=[x,0,0,y,x===1?0:w,y===1?0:h]
    // Folded corners, engraved acanthus and a small four-point star.
    draw('M16 16H82L16 82Z',ink)
    draw('M16 16H58L16 58Z',gilt)
    draw('M16 16H49L16 49Z','#e7cd8d')
    draw('M22 22H45L22 45Z',ink)
    line('M18 76L76 18 M21 67L67 21','#e7cd8d',.65)
    draw('M43 32Q44 42 54 43Q44 44 43 54Q42 44 32 43Q42 42 43 32Z','#ffedbc')
    line('M40 137C40 69 48 45 103 41C132 39 150 45 156 35M45 98C43 64 66 44 94 45',gold,.82)
    for (const swap of [false,true]) {
      matrix=swap?[0,y,x,0,x===1?0:w,y===1?0:h]:[x,0,0,y,x===1?0:w,y===1?0:h]
      draw('M56 62C55 47 72 38 70 50C68 55 60 54 56 62ZM66 55C75 38 90 40 99 46C83 42 82 57 66 55Z',gilt)
      draw('M81 47C100 45 110 56 133 45C117 62 101 50 81 47Z',gold)
      line('M54 71C57 52 84 51 86 64C89 76 72 76 76 66C78 62 82 64 81 68M89 55C97 59 101 48 119 55',gold,.78)
      draw('M58 70Q64 57 74 59Q72 67 58 70Z',gold)
      draw('M99 39C118 29 132 44 151 37C132 48 115 33 99 39Z',gilt)
      tile(144,46,1.8)
      tile(164,36,1.25)
    }
  }
  for(const s of [1,-1]){
    matrix=[s,0,0,1,c,0]
    line('M22 44H137M35 48H118M76 44Q129 44 161 44',gilt,.53)
    tile(166,44,2.2)
    tile(174,44,1.15)
    draw('M15 69Q34 63 40 37Q38 61 15 69Z',gold)
    for(let i=0;i<5;i++) {
      const a=.38+i*.24,b=20+19*Math.sin(a),d=36+32*Math.cos(a)
      matrix=[s*Math.cos(a),-Math.sin(a),s*Math.sin(a),Math.cos(a),c+s*b,d]
      draw('M0 0C0 -6 4 -8 7 -9Q6 -2 0 0ZM-1 1Q4 6 11 3Q6 0 -1 1Z',i%2?gold:gilt)
    }
    matrix=[s,0,0,1,c,0]
    line('M16 536H240 M16 536Q43 526 68 532T116 533',gilt,.56)
    tile(246,536,2.2)
    tile(256,536,1.2)
    draw('M10 536Q19 528 35 532Q21 532 10 536Z',gold)
    line('M43 430V417H30M43 482V495H30',gold,.94)
    tile(49,456,2.4)
  }
  matrix=[1,0,0,1,c,0]
  tile(0,536,4.3)
  tile(0,536,2,'#fffcf4')
  return shapes
}
