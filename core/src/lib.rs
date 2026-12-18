use chrono::{Datelike, Days, NaiveDate};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet, VecDeque};

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Entry {
    day: NaiveDate,
    min: u32,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Task {
    id: String,
    name: String,
    minutes: u32,
    logs: Vec<Entry>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    after: Option<NaiveDate>,
}

impl Task {
    fn remaining(&self) -> u32 {
        self.minutes
            .saturating_sub(self.logs.iter().map(|log| log.min).sum())
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Project {
    id: String,
    name: String,
    category: u8,
    priority: u8,
    tasks: Vec<Task>,
    #[serde(default, skip_serializing_if = "is_false")]
    example: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    paused: bool,
}

fn is_false(value: &bool) -> bool {
    !value
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Plan {
    projects: Vec<Project>,
    budgets: [u32; 5],
    reserve: u32,
    limit: usize,
    scheduled: BTreeMap<String, NaiveDate>,
}

const INVALID: &str = "Проверь названия, даты и длительность этапов.";

fn valid_id(id: &str) -> bool {
    (1..=64).contains(&id.len())
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
}

fn valid_name(name: &str) -> bool {
    !name.trim().is_empty() && name.trim().encode_utf16().count() <= 100
}

impl Plan {
    pub fn validate(&self) -> Result<(), &'static str> {
        if self.reserve > 60
            || !(1..=4).contains(&self.limit)
            || !self.budgets.iter().any(|&m| m > 0)
            || self
                .budgets
                .iter()
                .any(|&m| m > 720 || (m > 0 && m <= self.reserve))
            || self.scheduled.keys().any(|id| !valid_id(id))
        {
            return Err(INVALID);
        }
        let mut ids = HashSet::new();
        for p in &self.projects {
            if !valid_id(&p.id)
                || !ids.insert(&p.id)
                || !valid_name(&p.name)
                || p.category > 3
                || !(1..=3).contains(&p.priority)
            {
                return Err(INVALID);
            }
            for t in &p.tasks {
                let mut days = HashSet::new();
                if !valid_id(&t.id)
                    || !ids.insert(&t.id)
                    || !valid_name(&t.name)
                    || !(1..=6000).contains(&t.minutes)
                    || t.logs.iter().any(|l| l.min == 0 || !days.insert(l.day))
                    || t.logs.iter().map(|l| u64::from(l.min)).sum::<u64>() > u64::from(t.minutes)
                {
                    return Err(INVALID);
                }
            }
        }
        Ok(())
    }

    fn task_mut(&mut self, id: &str) -> Result<&mut Task, &'static str> {
        self.projects
            .iter_mut()
            .flat_map(|p| &mut p.tasks)
            .find(|t| t.id == id)
            .ok_or("Этап не найден.")
    }

    pub fn record(&mut self, id: &str, amount: i32, day: NaiveDate) -> Result<(), &'static str> {
        let task = self.task_mut(id)?;
        if amount > 0 {
            let minutes = task.remaining().min(amount as u32);
            if let Some(log) = task.logs.iter_mut().find(|log| log.day == day) {
                log.min += minutes;
            } else if minutes > 0 {
                task.logs.push(Entry { day, min: minutes });
            }
            task.after = None;
            self.scheduled.remove(id);
        } else if let Some(index) = task.logs.iter().position(|log| log.day == day) {
            let log = &mut task.logs[index];
            log.min = log.min.saturating_sub(amount.unsigned_abs());
            if log.min == 0 {
                task.logs.remove(index);
            }
        }
        Ok(())
    }

    pub fn defer(&mut self, id: &str, day: NaiveDate) -> Result<(), &'static str> {
        self.task_mut(id)?.after = Some(day);
        self.scheduled.remove(id);
        Ok(())
    }

    pub fn stamp(&mut self, now: NaiveDate) {
        let through = now
            .checked_add_days(Days::new(42))
            .unwrap_or(NaiveDate::MAX);
        let mut scheduled = BTreeMap::new();
        for block in schedule(self, now, through) {
            if !block.done {
                let id = &self.projects[block.project].tasks[block.task].id;
                scheduled.entry(id.clone()).or_insert_with(|| {
                    if block.carry {
                        self.scheduled[id]
                    } else {
                        block.day
                    }
                });
            }
        }
        self.scheduled = scheduled;
    }
}

#[derive(Serialize)]
pub struct Block {
    day: NaiveDate,
    project: usize,
    task: usize,
    amount: u32,
    done: bool,
    offset: u32,
    carry: bool,
}

struct Queue {
    project: usize,
    total: u32,
    tasks: VecDeque<(usize, u32)>,
}

pub fn schedule(plan: &Plan, now: NaiveDate, through: NaiveDate) -> Vec<Block> {
    let mut blocks = Vec::new();
    let mut busy = BTreeMap::<NaiveDate, u32>::new();
    let mut active = HashSet::new();
    for (project, p) in plan.projects.iter().enumerate() {
        for (task, t) in p.tasks.iter().enumerate() {
            let mut offset = 0;
            for log in &t.logs {
                *busy.entry(log.day).or_default() += log.min;
                if log.day == now {
                    active.insert(project);
                }
                blocks.push(Block {
                    day: log.day,
                    project,
                    task,
                    amount: log.min,
                    done: true,
                    offset,
                    carry: false,
                });
                offset += log.min;
            }
        }
    }
    let mut queues: Vec<_> = plan
        .projects
        .iter()
        .enumerate()
        .filter(|(_, p)| !p.paused)
        .map(|(project, p)| Queue {
            project,
            total: 0,
            tasks: p
                .tasks
                .iter()
                .enumerate()
                .map(|(i, t)| (i, t.remaining()))
                .filter(|&(_, rem)| rem > 0)
                .collect(),
        })
        .collect();

    for day in now.iter_days().take_while(|&day| day <= through) {
        if queues.iter().all(|q| q.tasks.is_empty()) {
            break;
        }
        let budget = plan
            .budgets
            .get(day.weekday().num_days_from_monday() as usize)
            .copied()
            .unwrap_or(0);
        let mut capacity = budget
            .saturating_sub(plan.reserve)
            .saturating_sub(busy.get(&day).copied().unwrap_or(0));
        let mut used = if day == now {
            active.clone()
        } else {
            HashSet::new()
        };
        let mut turns = HashSet::new();
        while capacity > 0 {
            let selected = queues
                .iter()
                .enumerate()
                .filter_map(|(i, q)| {
                    let &(task, rem) = q.tasks.front()?;
                    let p = &plan.projects[q.project];
                    let t = &p.tasks[task];
                    if t.after.is_some_and(|after| after > day)
                        || (used.len() >= plan.limit && !used.contains(&q.project))
                    {
                        return None;
                    }
                    let overdue = plan.scheduled.get(&t.id).is_some_and(|&date| date < now);
                    let score = 8000 * i64::from(t.after.is_some())
                        + 4000 * i64::from(overdue)
                        + 2000 * i64::from(rem < t.minutes)
                        - 1000 * i64::from(turns.contains(&q.project))
                        + 500 * i64::from(!turns.is_empty() && rem <= capacity)
                        + 30 * i64::from(p.priority);
                    // Scale by 6 to compare all three priority weights without rounding.
                    let score = 6 * score - i64::from(q.total) * (6 / i64::from(p.priority));
                    Some((score, std::cmp::Reverse(i), overdue))
                })
                .max();
            let Some((_, std::cmp::Reverse(i), overdue)) = selected else {
                break;
            };
            let q = &mut queues[i];
            let &(task, rem) = q.tasks.front().unwrap();
            if !turns.is_empty() && capacity < 25 && rem > capacity {
                break;
            }
            let t = &plan.projects[q.project].tasks[task];
            let amount = capacity.min(rem);
            blocks.push(Block {
                day,
                project: q.project,
                task,
                amount,
                done: false,
                offset: t.minutes - rem,
                carry: overdue && rem == t.remaining(),
            });
            q.total += amount;
            capacity -= amount;
            used.insert(q.project);
            turns.insert(q.project);
            if rem == amount {
                q.tasks.pop_front();
            } else {
                q.tasks[0].1 -= amount;
            }
        }
    }
    blocks
}

#[cfg(target_arch = "wasm32")]
mod browser {
    use super::*;
    use wasm_bindgen::prelude::*;

    fn error(err: impl ToString) -> JsValue {
        JsValue::from_str(&err.to_string())
    }

    fn date(value: &str) -> Result<NaiveDate, JsValue> {
        value.parse().map_err(error)
    }

    fn plan(json: &str) -> Result<Plan, JsValue> {
        let plan: Plan = serde_json::from_str(json).map_err(error)?;
        plan.validate().map_err(error)?;
        Ok(plan)
    }

    #[wasm_bindgen]
    pub fn schedule_plan(json: &str, now: &str, through: &str) -> Result<String, JsValue> {
        serde_json::to_string(&schedule(&plan(json)?, date(now)?, date(through)?)).map_err(error)
    }

    #[wasm_bindgen]
    pub fn stamp_plan(json: &str, now: &str) -> Result<String, JsValue> {
        let mut plan = plan(json)?;
        plan.stamp(date(now)?);
        serde_json::to_string(&plan).map_err(error)
    }

    #[wasm_bindgen]
    pub fn record_work(json: &str, id: &str, amount: i32, day: &str) -> Result<String, JsValue> {
        let mut plan = plan(json)?;
        plan.record(id, amount, date(day)?).map_err(error)?;
        serde_json::to_string(&plan).map_err(error)
    }

    #[wasm_bindgen]
    pub fn defer_task(json: &str, id: &str, day: &str) -> Result<String, JsValue> {
        let mut plan = plan(json)?;
        plan.defer(id, date(day)?).map_err(error)?;
        serde_json::to_string(&plan).map_err(error)
    }
}

#[cfg(not(target_arch = "wasm32"))]
pub mod storage;
