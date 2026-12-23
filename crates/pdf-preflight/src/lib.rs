//! ARQORA pdf-preflight domain crate (native, tested).
//! Mirrors the sheet preflight checks in `SheetsStudio.preflight`.

#[derive(Debug, PartialEq)]
pub enum Issue { InvalidPageSize, MarginTooLarge, LineBelowMinimum, LowDpi, MissingScale }

pub fn effective_dpi(pixel_width: f64, placed_width_mm: f64) -> f64 {
    if placed_width_mm <= 0.0 { return 0.0; }
    pixel_width / (placed_width_mm / 25.4)
}

pub fn check_sheet(page_w_mm: f64, page_h_mm: f64, margin_mm: f64, line_weights_mm: &[f64], min_weight: f64, img_pixels: f64, img_placed_mm: f64, has_scale: bool) -> Vec<Issue> {
    let mut issues = Vec::new();
    if page_w_mm <= 0.0 || page_h_mm <= 0.0 { issues.push(Issue::InvalidPageSize); }
    if margin_mm * 2.0 >= page_w_mm.min(page_h_mm) && page_w_mm > 0.0 { issues.push(Issue::MarginTooLarge); }
    if line_weights_mm.iter().any(|w| *w < min_weight) { issues.push(Issue::LineBelowMinimum); }
    if img_pixels > 0.0 && effective_dpi(img_pixels, img_placed_mm) < 150.0 { issues.push(Issue::LowDpi); }
    if !has_scale { issues.push(Issue::MissingScale); }
    issues
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn clean_sheet_passes() {
        assert!(check_sheet(420., 297., 10., &[0.5, 0.25], 0.13, 2000., 200., true).is_empty());
    }
    #[test]
    fn issues_detected() {
        let v = check_sheet(420., 297., 10., &[0.05], 0.13, 300., 300., false);
        assert!(v.contains(&Issue::LineBelowMinimum));
        assert!(v.contains(&Issue::LowDpi));
        assert!(v.contains(&Issue::MissingScale));
        assert!(check_sheet(0., 297., 10., &[], 0.13, 0., 0., true).contains(&Issue::InvalidPageSize));
    }
    #[test]
    fn dpi_math() {
        assert!((effective_dpi(2540., 254.) - 254.).abs() < 0.01);
    }
}
