from fastapi.testclient import TestClient


def signup_and_login(
    client: TestClient,
    name: str,
    email: str,
    password: str = "secret123",
) -> tuple[str, dict]:
    res = client.post(
        "/api/auth/signup",
        json={"name": name, "email": email, "password": password},
    )
    assert res.status_code == 201, res.text
    body = res.json()
    return body["access_token"], body["user"]


def auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_health_endpoint(client: TestClient):
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok"}


def test_signup_login_and_me(client: TestClient):
    token, user = signup_and_login(client, "Alice", "alice@example.com")
    assert user["email"] == "alice@example.com"
    assert user["name"] == "Alice"

    # Duplicate email fails
    dup = client.post(
        "/api/auth/signup",
        json={"name": "Alice 2", "email": "ALICE@example.com", "password": "secret123"},
    )
    assert dup.status_code == 409

    # Login succeeds
    login_res = client.post(
        "/api/auth/login",
        json={"email": "alice@example.com", "password": "secret123"},
    )
    assert login_res.status_code == 200
    assert login_res.json()["access_token"]

    # Bad password fails
    bad_login = client.post(
        "/api/auth/login",
        json={"email": "alice@example.com", "password": "wrong-password"},
    )
    assert bad_login.status_code == 401

    # /me requires valid token
    assert client.get("/api/auth/me").status_code == 401
    me_res = client.get("/api/auth/me", headers=auth_headers(token))
    assert me_res.status_code == 200
    assert me_res.json()["email"] == "alice@example.com"


def test_lists_and_user_isolation(client: TestClient):
    alice_token, _ = signup_and_login(client, "Alice", "alice@example.com")
    bob_token, _ = signup_and_login(client, "Bob", "bob@example.com")

    # Signup seeds Personal and Work lists
    alice_lists = client.get("/api/lists", headers=auth_headers(alice_token)).json()
    assert [l["name"] for l in alice_lists] == ["Personal", "Work"]

    # Create a custom list
    create_res = client.post(
        "/api/lists",
        json={"name": "Fitness"},
        headers=auth_headers(alice_token),
    )
    assert create_res.status_code == 201
    fitness_list_id = create_res.json()["id"]

    # Duplicate list name (case-insensitive) for same user is rejected
    dup_res = client.post(
        "/api/lists",
        json={"name": "fitness"},
        headers=auth_headers(alice_token),
    )
    assert dup_res.status_code == 409

    # Create a task in Alice's list
    task_res = client.post(
        "/api/tasks",
        json={"title": "Run 5km", "list_id": fitness_list_id},
        headers=auth_headers(alice_token),
    )
    assert task_res.status_code == 201
    alice_task_id = task_res.json()["id"]

    # Bob cannot see Alice's list or tasks, nor mutate/delete them
    bob_lists = client.get("/api/lists", headers=auth_headers(bob_token)).json()
    assert all(l["id"] != fitness_list_id for l in bob_lists)

    bob_tasks = client.get("/api/tasks", headers=auth_headers(bob_token)).json()
    assert bob_tasks["total"] == 0

    assert (
        client.get(
            f"/api/tasks?list_id={fitness_list_id}",
            headers=auth_headers(bob_token),
        ).status_code
        == 404
    )
    assert (
        client.post(
            "/api/tasks",
            json={"title": "Hijack", "list_id": fitness_list_id},
            headers=auth_headers(bob_token),
        ).status_code
        == 404
    )
    assert (
        client.patch(
            f"/api/tasks/{alice_task_id}",
            json={"is_done": True},
            headers=auth_headers(bob_token),
        ).status_code
        == 404
    )
    assert (
        client.delete(
            f"/api/tasks/{alice_task_id}",
            headers=auth_headers(bob_token),
        ).status_code
        == 404
    )
    assert (
        client.delete(
            f"/api/lists/{fitness_list_id}",
            headers=auth_headers(bob_token),
        ).status_code
        == 404
    )


def test_task_crud_edit_and_delete(client: TestClient):
    token, _ = signup_and_login(client, "Alice", "alice@example.com")
    lists = client.get("/api/lists", headers=auth_headers(token)).json()
    work_id = next(l["id"] for l in lists if l["name"] == "Work")

    created = client.post(
        "/api/tasks",
        json={
            "title": "Draft API spec",
            "list_id": work_id,
            "priority": "high",
            "due_date": "2026-12-20",
        },
        headers=auth_headers(token),
    )
    assert created.status_code == 201
    task = created.json()
    assert task["title"] == "Draft API spec"
    assert task["is_done"] is False
    assert task["priority"] == "high"
    assert task["due_date"] == "2026-12-20"
    assert task["list_name"] == "Work"

    # Toggle done & edit title/priority/clear due_date
    edited = client.patch(
        f"/api/tasks/{task['id']}",
        json={
            "title": "Finalize API spec",
            "is_done": True,
            "priority": "low",
            "due_date": None,
        },
        headers=auth_headers(token),
    )
    assert edited.status_code == 200
    updated = edited.json()
    assert updated["title"] == "Finalize API spec"
    assert updated["is_done"] is True
    assert updated["priority"] == "low"
    assert updated["due_date"] is None

    # Delete task
    del_res = client.delete(f"/api/tasks/{task['id']}", headers=auth_headers(token))
    assert del_res.status_code == 204
    remaining = client.get("/api/tasks", headers=auth_headers(token)).json()
    assert remaining["total"] == 0


def test_filters_search_sorting_and_pagination(client: TestClient):
    token, _ = signup_and_login(client, "Alice", "alice@example.com")
    lists = client.get("/api/lists", headers=auth_headers(token)).json()
    personal_id = next(l["id"] for l in lists if l["name"] == "Personal")
    work_id = next(l["id"] for l in lists if l["name"] == "Work")

    seed_tasks = [
        {"title": "Buy groceries", "list_id": personal_id, "priority": "low", "due_date": "2026-12-15"},
        {"title": "Submit quarterly report", "list_id": work_id, "priority": "high", "due_date": "2026-12-08"},
        {"title": "Prepare sprint demo", "list_id": work_id, "priority": "medium", "due_date": "2026-12-10"},
        {"title": "Clean desk", "list_id": personal_id, "priority": "low", "due_date": None},
        {"title": "Review quarterly budget", "list_id": work_id, "priority": "high", "due_date": "2026-12-07"},
    ]
    created_ids = []
    for item in seed_tasks:
        r = client.post("/api/tasks", json=item, headers=auth_headers(token))
        assert r.status_code == 201
        created_ids.append(r.json()["id"])

    # Mark first task completed
    client.patch(
        f"/api/tasks/{created_ids[0]}",
        json={"is_done": True},
        headers=auth_headers(token),
    )

    # Filter by list
    work_only = client.get(f"/api/tasks?list_id={work_id}", headers=auth_headers(token)).json()
    assert work_only["total"] == 3

    # Filter by status
    active_only = client.get("/api/tasks?status=active", headers=auth_headers(token)).json()
    assert active_only["total"] == 4
    completed_only = client.get("/api/tasks?status=completed", headers=auth_headers(token)).json()
    assert completed_only["total"] == 1
    assert completed_only["items"][0]["title"] == "Buy groceries"

    # Search by title
    search_res = client.get("/api/tasks?q=Quarterly", headers=auth_headers(token)).json()
    assert search_res["total"] == 2

    # Sort by due_date ascending (undated tasks go last)
    due_asc = client.get(
        "/api/tasks?sort_by=due_date&sort_order=asc",
        headers=auth_headers(token),
    ).json()
    due_titles = [t["title"] for t in due_asc["items"]]
    assert due_titles[0] == "Review quarterly budget"
    assert due_titles[-1] == "Clean desk"

    # Sort by priority descending (High -> Medium -> Low)
    prio_desc = client.get(
        "/api/tasks?sort_by=priority&sort_order=desc",
        headers=auth_headers(token),
    ).json()
    priorities = [t["priority"] for t in prio_desc["items"]]
    assert priorities == ["high", "high", "medium", "low", "low"]

    # Pagination
    page1 = client.get("/api/tasks?page=1&page_size=2", headers=auth_headers(token)).json()
    page2 = client.get("/api/tasks?page=2&page_size=2", headers=auth_headers(token)).json()
    page3 = client.get("/api/tasks?page=3&page_size=2", headers=auth_headers(token)).json()
    assert page1["total"] == 5
    assert page1["total_pages"] == 3
    assert len(page1["items"]) == 2
    assert len(page2["items"]) == 2
    assert len(page3["items"]) == 1
    all_paginated_ids = {t["id"] for p in (page1, page2, page3) for t in p["items"]}
    assert len(all_paginated_ids) == 5
