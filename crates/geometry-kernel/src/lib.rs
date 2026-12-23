//! ARQORA geometry kernel (Rust → WebAssembly, no wasm-bindgen).
//!
//! ABI over WASM linear memory — JS side: `src/core/wasm/kernel.ts`
//!   alloc(len: u32) -> ptr:u32            (leak a zeroed buffer of len bytes)
//!   dealloc(ptr: u32, len: u32)           (reclaim via Vec::from_raw_parts)
//!   simplify(ptr, len_bytes, eps:f32) -> packed u64 (ptr | len<<32)
//!       input/output: little-endian f32 pairs (x,y,x,y,...)
//!       Douglas–Peucker polyline simplification (iterative stack).
//!   measure(ptr, len_bytes) -> packed u64 (area_bits | perimeter_bits as two u32 in f64 bits?) 
//!       Simpler: two exported f32-returning fns are awkward across ABI, so:
//!   polygon_area(ptr,len) -> f64 bits packed in u64 (JS: DataView getFloat64)
//!   path_length(ptr,len)  -> f64 bits packed in u64
//!
//! All functions are pure and allocation-safe: JS owns buffers it allocs and
//! must dealloc the returned buffer with the returned length.

use std::alloc::{alloc as sys_alloc, dealloc as sys_dealloc, Layout};
use std::slice;

#[no_mangle]
pub extern "C" fn alloc(len: u32) -> u32 {
    if len == 0 { return 0; }
    let layout = Layout::from_size_align(len as usize, 4).unwrap();
    unsafe { sys_alloc(layout) as u32 }
}

#[no_mangle]
pub extern "C" fn dealloc(ptr: u32, len: u32) {
    if ptr == 0 || len == 0 { return; }
    let layout = Layout::from_size_align(len as usize, 4).unwrap();
    unsafe { sys_dealloc(ptr as *mut u8, layout); }
}

fn read_f32s(ptr: u32, len: u32) -> Vec<f32> {
    if ptr == 0 || len < 8 { return Vec::new(); }
    let s = unsafe { slice::from_raw_parts(ptr as *const u8, len as usize) };
    let mut out = Vec::with_capacity(len as usize / 4);
    for i in (0..s.len()).step_by(4) {
        if i + 4 <= s.len() { out.push(f32::from_le_bytes([s[i], s[i+1], s[i+2], s[i+3]])); }
    }
    out
}

fn write_f32s(data: &[f32]) -> u64 {
    let bytes = data.len() * 4;
    let ptr = unsafe { sys_alloc(Layout::from_size_align(bytes,4).unwrap()) } as u32;
    if bytes == 0 { return 0; }
    let dst = unsafe { slice::from_raw_parts_mut(ptr as *mut u8, bytes) };
    for (i, v) in data.iter().enumerate() {
        dst[i*4..i*4+4].copy_from_slice(&v.to_le_bytes());
    }
    (ptr as u64) | ((bytes as u64) << 32)
}

fn pack(ptr: u32, len: u32) -> u64 { (ptr as u64) | ((len as u64) << 32) }

fn seg_dist(px: f64, py: f64, ax: f64, ay: f64, bx: f64, by: f64) -> f64 {
    let dx = bx - ax; let dy = by - ay;
    let l2 = dx*dx + dy*dy;
    if l2 == 0.0 { return ((px-ax).powi(2) + (py-ay).powi(2)).sqrt(); }
    let mut t = ((px-ax)*dx + (py-ay)*dy) / l2;
    if t < 0.0 { t = 0.0; } else if t > 1.0 { t = 1.0; }
    let cx = ax + t*dx; let cy = ay + t*dy;
    ((px-cx).powi(2) + (py-cy).powi(2)).sqrt()
}

/// Douglas–Peucker. Input f32 xy pairs. Returns packed (ptr,len) of simplified f32 buffer.
#[no_mangle]
pub extern "C" fn simplify(ptr: u32, len: u32, eps: f32) -> u64 {
    let v = read_f32s(ptr, len);
    let n = v.len() / 2;
    if n <= 2 { return write_f32s(&v); }
    let mut keep = vec![false; n];
    keep[0] = true; keep[n-1] = true;
    let mut stack: Vec<(usize, usize)> = vec![(0, n-1)];
    while let Some((a, b)) = stack.pop() {
        if b <= a + 1 { continue; }
        let (ax, ay) = (v[a*2] as f64, v[a*2+1] as f64);
        let (bx, by) = (v[b*2] as f64, v[b*2+1] as f64);
        let mut maxd = -1.0f64; let mut idx = a;
        for i in (a+1)..b {
            let d = seg_dist(v[i*2] as f64, v[i*2+1] as f64, ax, ay, bx, by);
            if d > maxd { maxd = d; idx = i; }
        }
        if maxd > eps as f64 {
            keep[idx] = true;
            stack.push((a, idx));
            stack.push((idx, b));
        }
    }
    let mut out: Vec<f32> = Vec::new();
    for i in 0..n { if keep[i] { out.push(v[i*2]); out.push(v[i*2+1]); } }
    write_f32s(&out)
}

/// Polygon area (shoelace, absolute). Returns f64 bits packed in u64.
#[no_mangle]
pub extern "C" fn polygon_area(ptr: u32, len: u32) -> u64 {
    let v = read_f32s(ptr, len);
    let n = v.len() / 2;
    if n < 3 { return 0.0f64.to_bits(); }
    let mut a = 0.0f64;
    for i in 0..n {
        let j = (i + 1) % n;
        a += v[i*2] as f64 * v[j*2+1] as f64 - v[j*2] as f64 * v[i*2+1] as f64;
    }
    (a.abs() / 2.0).to_bits()
}

/// Open-path length. Returns f64 bits packed in u64.
#[no_mangle]
pub extern "C" fn path_length(ptr: u32, len: u32) -> u64 {
    let v = read_f32s(ptr, len);
    let n = v.len() / 2;
    if n < 2 { return 0.0f64.to_bits(); }
    let mut s = 0.0f64;
    for i in 0..n-1 {
        let dx = v[(i+1)*2] as f64 - v[i*2] as f64;
        let dy = v[(i+1)*2+1] as f64 - v[i*2+1] as f64;
        s += (dx*dx + dy*dy).sqrt();
    }
    s.to_bits()
}

// ================= Image kernels (u8 grayscale/binary buffers) =================

fn read_u8s(ptr: u32, len: u32) -> Vec<u8> {
    if ptr == 0 || len == 0 { return Vec::new(); }
    unsafe { slice::from_raw_parts(ptr as *const u8, len as usize) }.to_vec()
}
fn write_u8s(data: &[u8]) -> u64 {
    let bytes = data.len();
    if bytes == 0 { return 0; }
    let ptr = unsafe { sys_alloc(Layout::from_size_align(bytes, 1).unwrap()) } as u32;
    let dst = unsafe { slice::from_raw_parts_mut(ptr as *mut u8, bytes) };
    dst.copy_from_slice(data);
    (ptr as u64) | ((bytes as u64) << 32)
}

/// Sauvola adaptive threshold. Input grayscale u8 (w*h). Output binary u8: 0=ink, 255=paper.
/// k: sensitivity (0.2 typical), window: odd window size (31 typical), R=128.
#[no_mangle]
pub extern "C" fn sauvola(ptr: u32, len: u32, w: u32, h: u32, k: f32, window: u32) -> u64 {
    let gray = read_u8s(ptr, len);
    let (w, h) = (w as usize, h as usize);
    if gray.len() < w * h || w == 0 || h == 0 { return write_u8s(&[]); }
    let iw = w + 1;
    let mut integral = vec![0f32; iw * (h + 1)];
    let mut integral_sq = vec![0f32; iw * (h + 1)];
    for y in 0..h {
        let mut row_sum = 0f32; let mut row_sq = 0f32;
        for x in 0..w {
            let v = gray[y * w + x] as f32;
            row_sum += v; row_sq += v * v;
            integral[(y + 1) * iw + x + 1] = integral[y * iw + x + 1] + row_sum;
            integral_sq[(y + 1) * iw + x + 1] = integral_sq[y * iw + x + 1] + row_sq;
        }
    }
    let half = (window / 2) as i32;
    let mut out = vec![255u8; w * h];
    let (k, r128) = (k as f64, 128.0f64);
    for y in 0..h as i32 {
        for x in 0..w as i32 {
            let x1 = (x - half).max(0) as usize; let x2 = (x + half).min(w as i32 - 1) as usize;
            let y1 = (y - half).max(0) as usize; let y2 = (y + half).min(h as i32 - 1) as usize;
            let cnt = ((x2 - x1 + 1) * (y2 - y1 + 1)) as f64;
            let idx = |ii: &Vec<f32>, yy: usize, xx: usize| ii[yy * iw + xx] as f64;
            let sum = idx(&integral, y2 + 1, x2 + 1) - idx(&integral, y1, x2 + 1) - idx(&integral, y2 + 1, x1) + idx(&integral, y1, x1);
            let sums = idx(&integral_sq, y2 + 1, x2 + 1) - idx(&integral_sq, y1, x2 + 1) - idx(&integral_sq, y2 + 1, x1) + idx(&integral_sq, y1, x1);
            let mean = sum / cnt;
            let var = (sums / cnt - mean * mean).max(0.0);
            let std = var.sqrt();
            let thr = mean * (1.0 + k * (std / r128 - 1.0));
            if (gray[y as usize * w + x as usize] as f64) < thr { out[y as usize * w + x as usize] = 0; }
        }
    }
    write_u8s(&out)
}

/// Zhang–Suen thinning. Input binary u8: 0=ink(foreground), 255=paper. Output u8: 1=skeleton, 0=background.
#[no_mangle]
pub extern "C" fn thin(ptr: u32, len: u32, w: u32, h: u32) -> u64 {
    let bin = read_u8s(ptr, len);
    let (w, h) = (w as usize, h as usize);
    if bin.len() < w * h || w == 0 || h == 0 { return write_u8s(&[]); }
    let mut img: Vec<u8> = bin.iter().map(|&v| if v == 0 { 1 } else { 0 }).collect();
    let get = |img: &Vec<u8>, x: i32, y: i32, w: usize, h: usize| -> u8 {
        if x < 0 || y < 0 || x as usize >= w || y as usize >= h { 0 } else { img[y as usize * w + x as usize] }
    };
    let mut changed = true; let mut iter = 0;
    while changed && iter < 200 {
        changed = false; iter += 1;
        for step in 0..2 {
            let mut rem: Vec<usize> = Vec::new();
            for y in 1..h - 1 { for x in 1..w - 1 {
                let idx = y * w + x;
                if img[idx] == 0 { continue; }
                let p: [u8; 8] = [
                    get(&img, x as i32, y as i32 - 1, w, h), get(&img, x as i32 + 1, y as i32 - 1, w, h),
                    get(&img, x as i32 + 1, y as i32, w, h), get(&img, x as i32 + 1, y as i32 + 1, w, h),
                    get(&img, x as i32, y as i32 + 1, w, h), get(&img, x as i32 - 1, y as i32 + 1, w, h),
                    get(&img, x as i32 - 1, y as i32, w, h), get(&img, x as i32 - 1, y as i32 - 1, w, h),
                ];
                let b: u8 = p.iter().sum();
                if b < 2 || b > 6 { continue; }
                let mut a = 0u8;
                for i in 0..8 { if p[i] == 0 && p[(i + 1) % 8] == 1 { a += 1; } }
                if a != 1 { continue; }
                if step == 0 { if p[0] * p[2] * p[4] != 0 { continue; } if p[2] * p[4] * p[6] != 0 { continue; } }
                else { if p[0] * p[2] * p[6] != 0 { continue; } if p[0] * p[4] * p[6] != 0 { continue; } }
                rem.push(idx);
            } }
            if !rem.is_empty() { changed = true; for i in rem { img[i] = 0; } }
        }
    }
    write_u8s(&img)
}

// ================= Bradley threshold + illumination enhance =================

fn integral_u8(gray: &[u8], w: usize, h: usize) -> Vec<f32> {
    let iw = w + 1;
    let mut integral = vec![0f32; iw * (h + 1)];
    for y in 0..h {
        let mut row = 0f32;
        for x in 0..w {
            row += gray[y * w + x] as f32;
            integral[(y + 1) * iw + x + 1] = integral[y * iw + x + 1] + row;
        }
    }
    integral
}
fn rect_sum(integral: &[f32], iw: usize, x1: usize, y1: usize, x2: usize, y2: usize) -> f64 {
    // inclusive bounds
    integral[(y2 + 1) * iw + x2 + 1] as f64 - integral[y1 * iw + x2 + 1] as f64
        - integral[(y2 + 1) * iw + x1] as f64 + integral[y1 * iw + x1] as f64
}

/// Bradley adaptive threshold. t ~ 0.15 typical.
#[no_mangle]
pub extern "C" fn bradley(ptr: u32, len: u32, w: u32, h: u32, t: f32) -> u64 {
    let gray = read_u8s(ptr, len);
    let (w, h) = (w as usize, h as usize);
    if gray.len() < w * h || w == 0 || h == 0 { return write_u8s(&[]); }
    let integral = integral_u8(&gray, w, h);
    let iw = w + 1;
    let s = (w / 8).max(1) as i32;
    let mut out = vec![255u8; w * h];
    for y in 0..h as i32 { for x in 0..w as i32 {
        let x1 = (x - s).max(0) as usize; let x2 = (x + s).min(w as i32 - 1) as usize;
        let y1 = (y - s).max(0) as usize; let y2 = (y + s).min(h as i32 - 1) as usize;
        let cnt = ((x2 - x1 + 1) * (y2 - y1 + 1)) as f64;
        let sum = rect_sum(&integral, iw, x1, y1, x2, y2);
        let thr = (sum / cnt) * (1.0 - t as f64);
        if (gray[y as usize * w + x as usize] as f64) < thr { out[y as usize * w + x as usize] = 0; }
    } }
    write_u8s(&out)
}

/// Illumination correction (divide by large-radius box blur) + contrast/brightness.
/// Matches TS enhanceGray: v=(src/bg)*255; v=128+(v-128)*contrast+brightness, clamped.
#[no_mangle]
pub extern "C" fn enhance(ptr: u32, len: u32, w: u32, h: u32, contrast: f32, brightness: f32) -> u64 {
    let gray = read_u8s(ptr, len);
    let (w, h) = (w as usize, h as usize);
    if gray.len() < w * h || w == 0 || h == 0 { return write_u8s(&[]); }
    let integral = integral_u8(&gray, w, h);
    let iw = w + 1;
    let r = ((w / 16).max(5)) as i32;
    let mut out = vec![0u8; w * h];
    for y in 0..h as i32 { for x in 0..w as i32 {
        let x1 = (x - r).max(0) as usize; let x2 = (x + r).min(w as i32 - 1) as usize;
        let y1 = (y - r).max(0) as usize; let y2 = (y + r).min(h as i32 - 1) as usize;
        let cnt = ((x2 - x1 + 1) * (y2 - y1 + 1)) as f64;
        let bg = rect_sum(&integral, iw, x1, y1, x2, y2) / cnt;
        let bg = if bg == 0.0 { 1.0 } else { bg };
        let mut v = (gray[y as usize * w + x as usize] as f64 / bg) * 255.0;
        v = 128.0 + (v - 128.0) * contrast as f64 + brightness as f64;
        out[y as usize * w + x as usize] = v.clamp(0.0, 255.0) as u8;
    } }
    write_u8s(&out)
}

// ================= Denoise (small ink-component removal) =================
/// Remove ink (0) connected components smaller than min_component. Input/output u8: 0=ink, 255=paper.
#[no_mangle]
pub extern "C" fn denoise(ptr: u32, len: u32, w: u32, h: u32, min_component: u32) -> u64 {
    let bin = read_u8s(ptr, len);
    let (w, h) = (w as usize, h as usize);
    if bin.len() < w * h || w == 0 || h == 0 { return write_u8s(&[]); }
    let mut out = bin.clone();
    let mut visited = vec![0u8; w * h];
    let mut stack: Vec<usize> = Vec::new();
    for start in 0..w * h {
        if bin[start] != 0 || visited[start] != 0 { continue; }
        let mut comp: Vec<usize> = Vec::new();
        stack.clear(); stack.push(start); visited[start] = 1;
        while let Some(idx) = stack.pop() {
            comp.push(idx);
            let x = idx % w; let y = idx / w;
            for (dx, dy) in [(1i32, 0i32), (-1, 0), (0, 1), (0, -1)] {
                let nx = x as i32 + dx; let ny = y as i32 + dy;
                if nx < 0 || ny < 0 || nx as usize >= w || ny as usize >= h { continue; }
                let ni = ny as usize * w + nx as usize;
                if bin[ni] == 0 && visited[ni] == 0 { visited[ni] = 1; stack.push(ni); }
            }
        }
        if comp.len() < min_component as usize { for i in comp { out[i] = 255; } }
    }
    write_u8s(&out)
}
