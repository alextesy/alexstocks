BEGIN;
GRANT USAGE ON SCHEMA intelligence TO :"worker_role", :"web_role";
GRANT SELECT ON intelligence.events, intelligence.research_playbooks,
    intelligence.research_playbook_pointer, intelligence.research_runs,
    intelligence.research_highlights, intelligence.research_followups,
    intelligence.research_replay_cases, intelligence.research_playbook_evaluations TO :"worker_role";
GRANT INSERT ON intelligence.research_playbooks, intelligence.research_runs,
    intelligence.research_highlights, intelligence.research_followups,
    intelligence.research_playbook_evaluations TO :"worker_role";
GRANT UPDATE (playbook_id) ON intelligence.research_playbook_pointer TO :"worker_role";
GRANT SELECT ON intelligence.research_runs, intelligence.research_highlights,
    intelligence.research_followups, intelligence.research_playbooks,
    intelligence.research_playbook_pointer TO :"web_role";
COMMIT;
