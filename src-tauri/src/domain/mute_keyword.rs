use std::str::FromStr;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum MuteKeywordScope {
    Title,
    Body,
    TitleAndBody,
}

impl MuteKeywordScope {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Title => "title",
            Self::Body => "body",
            Self::TitleAndBody => "title_and_body",
        }
    }
}

impl FromStr for MuteKeywordScope {
    type Err = String;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        match value {
            "title" => Ok(Self::Title),
            "body" => Ok(Self::Body),
            "title_and_body" => Ok(Self::TitleAndBody),
            other => Err(format!("Unknown mute keyword scope: {other}")),
        }
    }
}

impl TryFrom<&str> for MuteKeywordScope {
    type Error = String;

    fn try_from(value: &str) -> Result<Self, Self::Error> {
        value.parse()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct MuteKeyword {
    pub id: String,
    pub keyword: String,
    pub scope: MuteKeywordScope,
    pub created_at: String,
    pub updated_at: String,
}

#[cfg(test)]
mod tests {
    use super::MuteKeywordScope;

    #[test]
    fn parses_known_scopes() {
        for (input, expected) in [
            ("title", MuteKeywordScope::Title),
            ("body", MuteKeywordScope::Body),
            ("title_and_body", MuteKeywordScope::TitleAndBody),
        ] {
            assert_eq!(input.parse::<MuteKeywordScope>().unwrap(), expected);
            assert_eq!(MuteKeywordScope::try_from(input).unwrap(), expected);
        }
    }

    #[test]
    fn rejects_unknown_scope_with_string_error() {
        let expected = "Unknown mute keyword scope: unknown";
        assert_eq!("unknown".parse::<MuteKeywordScope>().unwrap_err(), expected);
        assert_eq!(MuteKeywordScope::try_from("unknown").unwrap_err(), expected);
    }
}
