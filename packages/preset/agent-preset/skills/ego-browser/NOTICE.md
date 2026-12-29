# NOTICE

This directory vendors the `ego-browser` Skill from
[citrolabs/ego-lite](https://github.com/citrolabs/ego-lite) (MIT License).

- Upstream path: `plugins/ego/skills/ego-browser/`
- Source: the Skill installed by ego(lite) 0.6.6.28 under `~/.agents/skills/ego-browser`
  (`SKILL.md` metadata version `2.3.1`).
- Copyright (c) Citro Labs. The original MIT `LICENSE` applies to this Skill.

The Skill only bootstraps the model: it asks the Agent to run `ego-browser skill`
and follow the guide printed by the locally installed ego(lite) runtime. GAIA does
not bundle the ego(lite) application; a machine without ego(lite) installed will
have the model follow `references/install.md` to install it.
