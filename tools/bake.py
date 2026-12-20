"""blender -b -t 2 --python tools/bake.py (from repository root).
Build high relief reference panels, then bake them onto three repeating UV tiles.
"""
import bpy, bmesh, numpy as np
from mathutils.bvhtree import BVHTree
from pathlib import Path
out=Path("assets/surfaces")
out.mkdir(exist_ok=True,parents=True)
N=512
y,x=np.mgrid[0:N,0:N]/2+.25
sin,cos=np.sin,np.cos
def sat(a):return np.clip(a,0.,1.)
def groove(a,w=1):return sat(1-abs(a)/w)
def plate():
    # Chamfered interlocking armor panels. Cast vertical rays from the low-poly tile.
    bm=bmesh.new()
    for i in range(4):
        for j in range(4):
            x0,y0=64*i,64*j
            cut=9 if (i+j)%2 else 4
            poly=[(2,2),(62-cut,2),(62,2+cut),(62,62),(2+cut,62),(2,62-cut)]
            a=[bm.verts.new((x0+u,y0+v,3+.4*((i+2*j)%3))) for u,v in poly]
            b=[bm.verts.new((v.co.x,v.co.y,0)) for v in a]
            bm.faces.new(a)
            for k in range(6):bm.faces.new([a[k],a[k-1],b[k-1],b[k]])
    bmesh.ops.bevel(bm,geom=list(bm.edges),offset=1.35,segments=4,affect='EDGES')
    tree=BVHTree.FromBMesh(bm)
    def ray(u,v):
        hit=tree.ray_cast((u,v,9),(0,0,-1))[0]
        return hit.z if hit else 0
    z=np.fromiter((ray(u,v) for u,v in zip(x.flat,y.flat)),float).reshape(x.shape)
    bm.free()
    return z
def bake(key,h,albedo,rough,metal,lit,tone):
    # Horizon occlusion with wrapping across tile boundaries.
    ao=0.
    for i,j in [(1,0),(-1,0),(0,1),(0,-1),(1,1),(-1,1),(1,-1),(-1,-1)]:
        oc=0.
        for d in [2,4,8,16,32]:
            oc=np.maximum(oc,(np.roll(h,(i*d,j*d),(0,1))-h)/(d*.5))
        ao+=oc/np.sqrt(1+oc*oc)
    ao=1-.86*ao/8
    # Tangent-space slopes, packing X in BC3 alpha and Y in green.
    dx=np.roll(h,1,1)-np.roll(h,-1,1)
    dy=np.roll(h,1,0)-np.roll(h,-1,0)
    l=.5/np.sqrt(1+dx*dx+dy*dy)
    for name,layers in [('relief',[0,.5+l*dy,0,.5+l*dx]),('finish',[rough,rough,rough,metal]),('pigment',[albedo*c*ao for c in tone]+[lit])]:
        a=np.stack([np.broadcast_to(s,h.shape) for s in layers],axis=-1)
        a=a.reshape(256,2,256,2,4).mean((1,3))
        np.rint(sat(a)*255).astype('u1').tofile(out/(key+'-'+name+'.raw'))
rng=np.random.default_rng(314)
noise=rng.normal(0,1,x.shape)
u,v=x%64,y%64
bolts=np.hypot(np.minimum(u,64-u)-9,np.minimum(v,64-v)-10)
vents=(x//64+y//64)%3==0
slot=groove(v%7-3,2)*sat(17-abs(v-32))*sat(16-abs(u-32))*vents
pin=groove(bolts-2,.94)
stripe=sat(2-abs(v-51))*sat(12-abs(u-32))
h=plate()-slot*1.7-pin*.73+noise*.04
bake('charter',h,.54+.079*h+noise*.028-.31*slot,.53-.061*h+.19*slot+noise*.041,.34+.49*sat(h/3),stripe*(.5+.5*cos(x*2)),(1,1,1))
a=2*np.pi*x/256
s=2*np.pi*y/256
arc=(y+12*sin(2*a)+6*cos(a))%32
inlay=groove(arc-5,1.5)
scale=sin(4*a+cos(8*s))
ridge=cos(arc*np.pi/16)
bake('caravan',ridge*2+scale-1.5*inlay+noise*.013,.77+.09*ridge+.1*scale,.24+.09*ridge+.21*inlay,.5+.27*scale,inlay*sat(.5+cos(3*a)),(1.02,1,.965))
fold=sin(6*s+sin(5*a)+sin(4*a+s))+.66*cos(7*a+2*sin(4*s))
vein=np.exp(-abs(fold)*6)
nodules=np.maximum(0,sin(18*a+3*fold)*cos(17*s+2*fold))**3
bake('marrow',fold*2+2.4*vein+nodules*.66+noise*.08,.76+fold*.06-.18*vein+noise*.042,.39-.21*vein-.1*nodules,0,vein,(1.07,.93,.91))
