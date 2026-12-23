//! ARQORA image-processing domain crate (native, tested).
//! Mirrors the shipped WASM kernels in `geometry-kernel` (sauvola/thin/bradley/enhance/denoise)
//! with a safe native API for tests and future extraction. The app loads `geometry-kernel` WASM.

/// Remove ink (0) connected components smaller than `min_component` (4-connectivity).
pub fn denoise(binary: &[u8], w: usize, h: usize, min_component: usize) -> Vec<u8> {
    let mut out = binary.to_vec();
    if binary.len() < w * h || w == 0 || h == 0 { return out; }
    let mut visited = vec![0u8; w * h];
    let mut stack: Vec<usize> = Vec::new();
    for start in 0..w * h {
        if binary[start] != 0 || visited[start] != 0 { continue; }
        let mut comp = Vec::new();
        stack.clear(); stack.push(start); visited[start] = 1;
        while let Some(idx) = stack.pop() {
            comp.push(idx);
            let (x, y) = (idx % w, idx / w);
            for (dx, dy) in [(1i32, 0i32), (-1, 0), (0, 1), (0, -1)] {
                let (nx, ny) = (x as i32 + dx, y as i32 + dy);
                if nx < 0 || ny < 0 || nx as usize >= w || ny as usize >= h { continue; }
                let ni = ny as usize * w + nx as usize;
                if binary[ni] == 0 && visited[ni] == 0 { visited[ni] = 1; stack.push(ni); }
            }
        }
        if comp.len() < min_component { for i in comp { out[i] = 255; } }
    }
    out
}

/// Bradley adaptive threshold (integral image). Output 0=ink, 255=paper.
pub fn bradley_threshold(gray: &[u8], w: usize, h: usize, t: f64) -> Vec<u8> {
    let mut out = vec![255u8; w * h];
    if gray.len() < w * h || w == 0 || h == 0 { return out; }
    let iw = w + 1;
    let mut integral = vec![0f64; iw * (h + 1)];
    for y in 0..h { let mut row = 0f64; for x in 0..w { row += gray[y * w + x] as f64; integral[(y + 1) * iw + x + 1] = integral[y * iw + x + 1] + row; } }
    let s = (w / 8).max(1) as i32;
    for y in 0..h as i32 { for x in 0..w as i32 {
        let x1 = (x - s).max(0) as usize; let x2 = (x + s).min(w as i32 - 1) as usize;
        let y1 = (y - s).max(0) as usize; let y2 = (y + s).min(h as i32 - 1) as usize;
        let cnt = ((x2 - x1 + 1) * (y2 - y1 + 1)) as f64;
        let sum = integral[(y2 + 1) * iw + x2 + 1] - integral[y1 * iw + x2 + 1] - integral[(y2 + 1) * iw + x1] + integral[y1 * iw + x1];
        if (gray[y as usize * w + x as usize] as f64) < (sum / cnt) * (1.0 - t) { out[y as usize * w + x as usize] = 0; }
    } }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn denoise_removes_specks_keeps_block() {
        let (w, h) = (20, 20);
        let mut img = vec![255u8; w * h];
        img[5 * w + 5] = 0; img[5 * w + 6] = 0;
        for y in 8..16 { for x in 8..16 { img[y * w + x] = 0; } }
        let out = denoise(&img, w, h, 5);
        assert_eq!(out[5 * w + 5], 255);
        assert_eq!(out.iter().filter(|&&v| v == 0).count(), 64);
    }
    #[test]
    fn bradley_detects_dark_bar() {
        let (w, h) = (32, 32);
        let mut g = vec![220u8; w * h];
        for y in 12..20 { for x in 4..28 { g[y * w + x] = 40; } }
        let out = bradley_threshold(&g, w, h, 0.18);
        assert_eq!(out.iter().filter(|&&v| v == 0).count(), 24 * 8);
    }
}
