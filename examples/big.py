"""Writes a V8 heap snapshot with a known leak: N sessions in globalThis.leak, linked both ways."""
import sys,json
N=int(sys.argv[1]); out=open(sys.argv[2],'w',buffering=1<<20)
F=6; K=7; BASE=6   # nodes: root, GC roots, global, leak array, its elements, a shared shape
nc=BASE+K*N; ec=6+N+N*11-2   # the first has no prev, the last no next
meta={"node_fields":["type","name","id","self_size","edge_count","detachedness"],"node_types":[["hidden","array","string","object","code","closure","regexp","number","native","synthetic","concatenated string","sliced string","symbol","bigint","object shape"],"string","number","number","number","number"],"edge_fields":["type","name_or_index","to_node"],"edge_types":[["context","element","property","internal","hidden","shortcut","weak"],"string_or_number","node"]}
S=["","(GC roots)","global","leak","Array","(object elements)","elements","map","Session","Object","data","prev","next","user","tags","system / Map"]
s={v:i for i,v in enumerate(S)}
out.write('{"snapshot":'+json.dumps({"meta":meta,"node_count":nc,"edge_count":ec,"trace_function_count":0},separators=(',',':'))+',\n"nodes":[')
w=lambda rows:out.write('\n,'.join(rows))
w([f"9,0,1,0,2,0",f"9,1,3,0,1,0",f"3,2,5,100,1,0",f"3,4,7,32,2,0",f"1,5,9,{8*N},{N},0","14,15,11,40,0,0"])
C=50000
for a in range(0,N,C):
    r=[]
    for i in range(a,min(N,a+C)):
        b=BASE+K*i; t=len(S)+3*i; d=2*b
        e=4-(i==0)-(i==N-1)
        r.append(f"3,8,{d+1},48,{e},0\n,3,9,{d+3},40,3,0\n,2,{t},{d+5},24,0,0\n,3,4,{d+7},32,2,0\n,1,5,{d+9},32,2,0\n,2,{t+1},{d+11},24,0,0\n,2,{t+2},{d+13},24,0,0")
    out.write('\n,'); w(r)
out.write('],\n"edges":[')
w([f"1,1,{1*F}",f"5,{s['global']},{2*F}",f"1,1,{2*F}",f"2,{s['leak']},{3*F}",f"3,{s['elements']},{4*F}",f"3,{s['map']},{5*F}"])
for a in range(0,N,C):
    out.write('\n,'); w([f"1,{i},{(BASE+K*i)*F}" for i in range(a,min(N,a+C))])
M=5*F
for a in range(0,N,C):
    r=[]
    for i in range(a,min(N,a+C)):
        b=(BASE+K*i)*F
        x=f"3,7,{M}\n,2,10,{b+F}"
        if i: x+=f"\n,2,11,{b-K*F}"
        if i<N-1: x+=f"\n,2,12,{b+K*F}"
        r.append(x+f"\n,3,7,{M}\n,2,13,{b+2*F}\n,2,14,{b+3*F}\n,3,7,{M}\n,3,6,{b+4*F}\n,1,0,{b+5*F}\n,1,1,{b+6*F}")
    out.write('\n,'); w(r)
out.write('],\n"trace_function_infos":[],\n"trace_tree":[],\n"samples":[],\n"locations":[],\n"strings":[')
w([json.dumps(x) for x in S])
for a in range(0,N,C):
    out.write(',\n'); out.write(',\n'.join(f'"user{i}",\n"a{i}",\n"b{i}"' for i in range(a,min(N,a+C))))
out.write(']}\n'); out.close()
print('nodes',nc,'edges',ec,'total self',132+0+8*N+40+N*224)
