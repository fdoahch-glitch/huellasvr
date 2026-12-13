import{aP as e,aS as s,aT as t,aU as n,aV as i}from"./babylon-Cg5KSlel.js";const r="volumetricLightingRenderVolumeVertexShader",a=`#include<__decl__sceneVertex>
#include<__decl__meshVertex>
attribute vec3 position;varying vec4 vWorldPos;void main(void) {vec4 worldPos=world*vec4(position,1.0);vWorldPos=worldPos;gl_Position=viewProjection*worldPos;}
`;e.ShadersStore[r]||(e.ShadersStore[r]=a);const c=[s,t,n,i];for(const o of c)e.IncludesShadersStore[o.name]||(e.IncludesShadersStore[o.name]=o.shader);const l={name:r,shader:a};export{l as volumetricLightingRenderVolumeVertexShader};
//# sourceMappingURL=volumetricLightingRenderVolume.vertex-l1j3mbu_.js.map
