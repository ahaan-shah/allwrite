//! ~/.config/allwrite/config.toml

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::PathBuf;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct FontCfg {
    pub text: String,
    pub code: String,
    pub size: f64,
    pub line_height: f64,
    pub column_width: u32,
}

impl Default for FontCfg {
    fn default() -> Self {
        Self {
            text: "Inter".into(),
            code: "JetBrains Mono".into(),
            size: 16.0,
            line_height: 1.6,
            column_width: 72,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct AppCfg {
    pub autosave: bool,
    pub remote_images: bool,
    /// Line numbers in Markdown and text files (code files always show them).
    pub line_numbers: bool,
    /// Color mode: "system" (pywal, else the desktop's light / dark setting), "light" or "dark".
    pub mode: String,
}

impl Default for AppCfg {
    fn default() -> Self {
        Self { autosave: false, remote_images: true, line_numbers: false, mode: "system".into() }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(default)]
pub struct Config {
    pub font: FontCfg,
    pub app: AppCfg,
    /// command id -> key combo, e.g. bold = "Ctrl+B"
    pub keys: BTreeMap<String, String>,
    /// theme slot -> pywal key or hex, e.g. accent = "color4"
    pub theme: BTreeMap<String, String>,
}

pub fn path() -> Option<PathBuf> {
    Some(dirs::config_dir()?.join("allwrite").join("config.toml"))
}

pub fn parse(text: &str) -> Result<Config, String> {
    toml::from_str(text).map_err(|e| {
        let line = e.span().map(|s| text[..s.start.min(text.len())].matches('\n').count() + 1);
        let what = e.message().lines().next().unwrap_or("").to_string();
        match line {
            Some(n) => format!("line {n}: {what}"),
            None => what,
        }
    })
}

/// The settings, and what is wrong with the file when it cannot be read (the defaults apply then).
pub fn load() -> (Config, Option<String>) {
    match path().and_then(|p| std::fs::read_to_string(p).ok()).map(|t| parse(&t)) {
        Some(Err(e)) => (Config::default(), Some(e)),
        Some(Ok(c)) => (c, None),
        None => (Config::default(), None),
    }
}

/// `text` with the settings that differ between `old` and `new` put in. Comments, order and settings changed
/// in the file by hand meanwhile stay. The app itself only ever changes [font] and [app].
fn merge(text: &str, old: &Config, new: &Config) -> Result<String, String> {
    if text.trim().is_empty() {
        return toml::to_string_pretty(new).map_err(|e| e.to_string());
    }
    parse(text).map_err(|e| format!("config.toml has a mistake in {e}"))?;
    let mut doc: toml_edit::Document = text.parse().map_err(|e: toml_edit::TomlError| e.message().to_string())?;
    let table = |c: &Config| toml::Value::try_from(c).map_err(|e| e.to_string());
    let (old, new) = (table(old)?, table(new)?);
    for section in ["font", "app"] {
        let Some(values) = new[section].as_table() else { continue };
        for (key, v) in values {
            if old[section].get(key) == Some(v) {
                continue;
            }
            let value: toml_edit::Value = match v {
                toml::Value::Boolean(b) => (*b).into(),
                toml::Value::Integer(i) => (*i).into(),
                toml::Value::Float(f) if f.fract() == 0.0 => (*f as i64).into(),
                toml::Value::Float(f) => (*f).into(),
                other => other.as_str().unwrap_or_default().into(),
            };
            let entry = doc[section].or_insert(toml_edit::table());
            // Keep a comment that follows the old value.
            match entry.get_mut(key).and_then(|i| i.as_value_mut()) {
                Some(old) => {
                    let decor = old.decor().clone();
                    *old = value;
                    *old.decor_mut() = decor;
                }
                None => entry[key] = toml_edit::value(value),
            }
        }
    }
    Ok(doc.to_string())
}

pub fn save(old: &Config, new: &Config) -> Result<(), String> {
    let p = path().ok_or("no config folder")?;
    let text = match std::fs::read_to_string(&p) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(e.to_string()),
    };
    let next = merge(&text, old, new)?;
    if next == text {
        return Ok(());
    }
    if let Some(dir) = p.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    crate::files::atomic_write(&p, next.as_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_gives_defaults() {
        let c = parse("").unwrap();
        assert_eq!(c, Config::default());
        assert_eq!(c.font.column_width, 72);
        assert!(c.app.remote_images);
        assert!(!c.app.line_numbers);
    }

    #[test]
    fn partial_overrides() {
        let c = parse("[font]\ntext = \"Literata\"\nsize = 18\n[keys]\nbold = \"Ctrl+Shift+B\"\n[theme]\naccent = \"color2\"\n").unwrap();
        assert_eq!(c.font.text, "Literata");
        assert_eq!(c.font.size, 18.0);
        assert_eq!(c.font.code, "JetBrains Mono");
        assert_eq!(c.keys["bold"], "Ctrl+Shift+B");
        assert_eq!(c.theme["accent"], "color2");
    }

    #[test]
    fn a_mistake_is_reported_and_the_file_left_alone() {
        let bad = "[font]\ntext = \"Inter\"\nsize = big\n";
        assert!(parse(bad).unwrap_err().starts_with("line 3"));
        assert!(merge(bad, &Config::default(), &Config::default()).is_err());
    }

    #[test]
    fn saving_changes_only_what_changed() {
        let text = "# mine\n[font]\ntext = \"Literata\" # nice\nsize = 18\n\n[keys]\nbold = \"Ctrl+Shift+B\"\n";
        let old = parse(text).unwrap();
        let mut new = old.clone();
        new.font.size = 19.0;
        new.font.line_height = 1.7;
        new.app.mode = "dark".into();
        let out = merge(text, &old, &new).unwrap();
        assert!(out.starts_with("# mine\n[font]\ntext = \"Literata\" # nice\nsize = 19\nline_height = 1.7\n"), "{out}");
        assert!(out.contains("[app]\nmode = \"dark\"") && out.contains("bold = \"Ctrl+Shift+B\"") && !out.contains("autosave"), "{out}");
        assert_eq!(parse(&out).unwrap(), new);
        // a change made by hand while the app runs survives
        let by_hand = text.replace("18", "18\ncolumn_width = 90");
        assert!(merge(&by_hand, &old, &new).unwrap().contains("column_width = 90"));
        assert_eq!(merge(text, &old, &old).unwrap(), text);
    }

    #[test]
    fn numbers_stay_short() {
        let mut c = Config::default();
        c.font.line_height = 1.6;
        assert!(merge("", &c, &c).unwrap().contains("line_height = 1.6\n"));
    }

    #[test]
    fn roundtrip() {
        let mut c = Config::default();
        c.font.text = "Noto Serif".into();
        c.app.autosave = true;
        c.app.line_numbers = true;
        let text = toml::to_string_pretty(&c).unwrap();
        assert_eq!(parse(&text).unwrap(), c);
    }
}
