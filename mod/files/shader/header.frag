
// ==========================================================================================================
// VRoid Avatar mod: draws a pre-rendered high-resolution avatar in world space at full screen resolution.
// Injected by mods/vroid_avatar/init.lua. All uniforms default to 0, which disables the avatar.
// ==========================================================================================================
uniform sampler2D vroid_tex;
uniform vec4 vroid_cfg;     // x: enabled, y: draw on top of the world, z: self-illumination 0..1, w: world units per atlas texel
uniform vec4 vroid_misc;    // x: swap red/blue, y: flip atlas vertically, z: debug box
uniform vec4 vroid_cam;     // camera bounds in world units (x, y, w, h) from GameGetCameraBounds()
uniform vec4 vroid_tint;    // rgb: color multiplier, a: opacity
uniform vec4 vroid_bounds;  // world-space AABB (x0, y0, x1, y1) that contains every layer, used for early-out
uniform vec4 vroid_l0_rect; // body layer: world rect (x0, y0, x1, y1), y grows downwards like Noita world coords
uniform vec4 vroid_l0_uv;   // body layer: atlas uv rect (u0, v0, u1, v1); u0 > u1 when mirrored
uniform vec4 vroid_l1_rect; // hair/head physics layer
uniform vec4 vroid_l1_uv;
uniform vec4 vroid_l2_rect; // skirt/body physics layer
uniform vec4 vroid_l2_uv;
uniform vec4 vroid_sway1;   // physics layer 1: xy displacement at full weight (world units), z: pivot y, w: length
uniform vec4 vroid_sway2;   // physics layer 2
uniform vec4 vroid_l1h_rect; // physics shape variants: h = blown back/forward shape, v = lifted/hanging shape
uniform vec4 vroid_l1h_uv;
uniform vec4 vroid_l1v_rect;
uniform vec4 vroid_l1v_uv;
uniform vec4 vroid_l2h_rect;
uniform vec4 vroid_l2h_uv;
uniform vec4 vroid_l2v_rect;
uniform vec4 vroid_l2v_uv;
uniform vec4 vroid_pw;       // variant weights: x/y layer 1 (h, v), z/w layer 2 (h, v)
uniform vec4 vroid_arm_rect; // back arm image in atlas pixels relative to the shoulder (ox, oy, w, h); w = 0 disables it
uniform vec4 vroid_arm_uv;   // atlas uv rect of the arm image
uniform vec4 vroid_arm_xf;   // shoulder world position (x, y), cos and sin of the rotation
uniform vec4 vroid_arm_misc; // x: -1 when mirrored, y: atlas pixels per world unit (includes the stretch)

vec4 vroid_fetch( vec2 wp, vec4 rect, vec4 uv )
{
	if( rect.z <= rect.x || rect.w <= rect.y ) return vec4( 0.0 );
	vec2 l = ( wp - rect.xy ) / ( rect.zw - rect.xy );
	if( l.x < 0.0 || l.y < 0.0 || l.x > 1.0 || l.y > 1.0 ) return vec4( 0.0 );
	vec2 t = mix( uv.xy, uv.zw, l );
	if( vroid_misc.y > 0.5 ) t.y = 1.0 - t.y;
	vec4 c = texture2D( vroid_tex, t );
	if( vroid_misc.x > 0.5 ) c.rgb = c.bgr;
	c.rgb *= c.a; // premultiply
	return c;
}

vec2 vroid_sway( vec2 wp, vec4 sw )
{
	if( sw.w <= 0.0 ) return wp;
	float t = clamp( ( wp.y - sw.z ) / sw.w, 0.0, 1.0 );
	return wp - sw.xy * ( t * t );
}

// the back arm, rotated around the shoulder so the hand stays on the held item
vec4 vroid_arm( vec2 wp )
{
	if( vroid_arm_rect.z <= 0.0 ) return vec4( 0.0 );
	vec2 m = wp - vroid_arm_xf.xy;
	m.x *= vroid_arm_misc.x;
	vec2 q = vec2( vroid_arm_xf.z * m.x + vroid_arm_xf.w * m.y, -vroid_arm_xf.w * m.x + vroid_arm_xf.z * m.y );
	vec2 l = ( q * vroid_arm_misc.y - vroid_arm_rect.xy ) / vroid_arm_rect.zw;
	if( l.x < 0.0 || l.y < 0.0 || l.x > 1.0 || l.y > 1.0 ) return vec4( 0.0 );
	vec2 t = mix( vroid_arm_uv.xy, vroid_arm_uv.zw, l );
	if( vroid_misc.y > 0.5 ) t.y = 1.0 - t.y;
	vec4 c = texture2D( vroid_tex, t );
	if( vroid_misc.x > 0.5 ) c.rgb = c.bgr;
	c.rgb *= c.a;
	return c;
}

// a physics layer: the neutral shape blended with the blown / lifted shapes
vec4 vroid_phys( vec2 p, vec4 r, vec4 uv, vec4 hr, vec4 huv, vec4 vr, vec4 vuv, vec2 w )
{
	vec4 c = vroid_fetch( p, r, uv ) * ( 1.0 - w.x - w.y );
	if( w.x > 0.001 ) c += vroid_fetch( p, hr, huv ) * w.x;
	if( w.y > 0.001 ) c += vroid_fetch( p, vr, vuv ) * w.y;
	return c;
}

vec4 vroid_layers( vec2 wp )
{
	vec4 c  = vroid_arm( wp );
	vec4 c0 = vroid_fetch( wp, vroid_l0_rect, vroid_l0_uv );
	c = c0 + c * ( 1.0 - c0.a );
	vec4 c2 = vroid_phys( vroid_sway( wp, vroid_sway2 ), vroid_l2_rect, vroid_l2_uv, vroid_l2h_rect, vroid_l2h_uv, vroid_l2v_rect, vroid_l2v_uv, vroid_pw.zw );
	c = c2 + c * ( 1.0 - c2.a );
	vec4 c1 = vroid_phys( vroid_sway( wp, vroid_sway1 ), vroid_l1_rect, vroid_l1_uv, vroid_l1h_rect, vroid_l1h_uv, vroid_l1v_rect, vroid_l1v_uv, vroid_pw.xy );
	c = c1 + c * ( 1.0 - c1.a );
	return c;
}

// returns a premultiplied color
vec4 vroid_sample( vec2 wp, vec2 world_per_screen_px )
{
	if( vroid_cfg.x < 0.5 ) return vec4( 0.0 );
	if( wp.x < vroid_bounds.x || wp.y < vroid_bounds.y || wp.x > vroid_bounds.z || wp.y > vroid_bounds.w ) return vec4( 0.0 );
	if( vroid_misc.z > 0.5 )
	{
		// debug: magenta box where the avatar should be, with the whole atlas stretched over it
		vec2 l = ( wp - vroid_bounds.xy ) / max( vroid_bounds.zw - vroid_bounds.xy, vec2( 0.001 ) );
		vec4 a = texture2D( vroid_tex, l );
		if( vroid_misc.x > 0.5 ) a.rgb = a.bgr;
		vec4 box = vec4( 0.35, 0.0, 0.35, 0.35 );
		return vec4( a.rgb * a.a, a.a ) + box * ( 1.0 - a.a );
	}

	vec4 c;
	// when the screen is coarser than the atlas, supersample to avoid shimmering
	if( world_per_screen_px.x > vroid_cfg.w * 1.25 )
	{
		vec2 d = world_per_screen_px * 0.25;
		c = 0.25 * ( vroid_layers( wp + vec2( -d.x, -d.y ) ) + vroid_layers( wp + vec2( d.x, -d.y ) )
		           + vroid_layers( wp + vec2( -d.x,  d.y ) ) + vroid_layers( wp + vec2( d.x,  d.y ) ) );
	}
	else
	{
		c = vroid_layers( wp );
	}

	c.rgb *= vroid_tint.rgb;
	c *= vroid_tint.a;
	return c;
}
// ==========================================================================================================

