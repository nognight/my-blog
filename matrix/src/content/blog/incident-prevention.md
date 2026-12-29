---
title: 'Preventing a Web Application Compromise from Spreading Across AWS'
description: 'A prioritized security checklist for blocking lateral movement across AWS workloads, hardening EC2 roles, SSH, databases, and web application exposure.'
pubDate: '2026-12-14'
heroImage: '../../assets/blog-placeholder-4.jpg'
---

**First priority — remove remote administration permissions from application roles.** In the [JGA incident](hacking-route.md), six minutes separated the first observed external use of an EC2 role from a root command on another host. The operator also reached a second host over SSH and retrieved command results containing sensitive data. Closing either route alone would have left the other available.

Use this checklist for each system and environment. Record the owner, test date and evidence for each check. For systems outside AWS, apply the same checks to workload identities, remote management services and centralized logs. The WordPress and PHP checks apply where those components are present.

## 1. Block the confirmed routes first

| Priority and owner | Control | How to verify |
| --- | --- | --- |
| 1 · Cloud team | Give each workload and environment a separate role. Remove permissions to send commands, start administrative sessions, read command results or assume an administrator role. Keep the permissions the management agent needs. | Review effective permissions, including wildcard grants and role trust. In staging, verify the workload is denied access to its own host and a peer for the operations listed below. Confirm the agent stays online. |
| 2 · Infrastructure team | Remove reusable SSH private keys from servers, images, shared storage and deployment packages. Revoke corresponding public keys on all destinations. Block SSH between application hosts by default and restrict sudo. | Review authorized keys and network rules. Verify that peer SSH is blocked and an approved administrator can still perform recovery. |
| 3 · Data team | Give each service a database account limited to required schemas and operations. Separate bulk export privileges. Restrict shared filesystem mounts and export directories by service. | With synthetic records, verify routine queries succeed while access to another service’s tables, files and exports fails. |
| 4 · Operations team | Restrict log searches and command output to authorized responders. Exclude credentials, private keys and personal records from command arguments, output and logs. | Check access to CloudWatch, S3 output locations and SSM results using an unrelated workload role. Run a staging job with synthetic sensitive fields and verify redaction. |

### AWS permissions to review

- Check `ssm:SendCommand`, `ssm:StartSession`, `ssm:GetCommandInvocation` and `ssm:ListCommandInvocations`. Review automation roles, `iam:PassRole` and `sts:AssumeRole` for indirect access. Test with a harmless approved document on disposable staging targets.
- Require MFA for human administrators. Use a separate, time-limited operations role. Restrict Run Command to approved documents and tagged targets. Keep unrestricted shell documents for audited emergency access. Prevent callers from changing the tags or documents that authorize them. See [AWS Run Command access controls](https://docs.aws.amazon.com/systems-manager/latest/userguide/run-command-setting-up.html) and [command data handling](https://docs.aws.amazon.com/systems-manager/latest/userguide/running-commands.html).
- Require IMDSv2 and disable instance metadata where unused. The [incident records](ssm-info/README.md) show IMDSv2-delivered credentials were used externally. Where calls go through VPC endpoints, evaluate restrictions comparing `aws:SourceVpc` with `aws:Ec2InstanceSourceVpc`. Scope them to EC2 credentials and test service-mediated calls and public endpoint dependencies before enforcement. See [EC2 metadata options](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/configuring-instance-metadata-options.html) and [AWS condition keys](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_condition-keys.html#condition-keys-ec2instancesourcevpc).

## 2. Reduce web application exposure

The initial entry point remains unknown. The API probes recorded in this incident came after root access. Treat the following as preventive checks even if a different entry point is eventually found.

| Area | Required change | Release check |
| --- | --- | --- |
| [WordPress](https://developer.wordpress.org/advanced-administration/security/hardening/) | Inventory core, plugins, themes and PHP. Upgrade to supported, patched releases. Remove unused components, require administrator MFA and disable dashboard file editing. Restrict public access to legacy systems pending remediation. | Compare deployed versions with the approved inventory. Verify the web process cannot modify application code and the deployment process can still apply updates. |
| [SQL injection](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html) | Bind query values with prepared statements. Map dynamic column names and sort directions to a fixed allowlist. Review custom API handlers and plugins. | Test input containing quotes as ordinary data. Verify unsupported sort fields are rejected and database errors stay out of responses. |
| [API authorization](https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/) | Check the caller’s permissions for each requested record and returned field. Limit bulk responses and protect export endpoints separately. | Use two test accounts. Confirm one cannot read the other’s private records or exports, including through list and search endpoints. |
| [PHP and uploads](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) | Store uploads outside the web root or on a separate static origin. Disable script handling in all writable paths, including shared storage. Allow only required file types and monitor changes to executable files. | Verify server configuration and use inert test files to confirm disallowed uploads are rejected and accepted files are never routed to PHP. |

## 3. Detect misuse and rehearse containment

Send CloudTrail management events, GuardDuty findings, host events, web requests and database audit logs to storage that workload roles cannot alter. Minimize sensitive fields. Correlate by timestamp, role session, instance, command ID and request ID where available.

| Signal | Response |
| --- | --- |
| [GuardDuty](https://docs.aws.amazon.com/guardduty/latest/ug/guardduty_finding-types-iam.html) reports EC2 credential use outside AWS, or a workload role requests remote execution | Page the on-call responder immediately. Identify the source role and every target. Check denied attempts as well as successful calls. |
| Unexpected command result retrieval, log searches or SSH between peers | Match the caller to an approved change. Review command status, output access, source host and destination privileges. |
| New executable files, unusual database reads, large exports or unexpected outbound transfers | Preserve file metadata and access records. Determine which records were read, staged and transferred separately. |

**If misuse is suspected**

1. Isolate affected workloads and restrict the compromised role immediately. Preserve logs and snapshots in a restricted account alongside containment. Network isolation alone leaves previously issued credentials usable elsewhere.
2. Block further credential issuance to compromised workloads and [revoke affected role sessions](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_use_revoke-sessions.html). Coordinate the impact on healthy services sharing that role. Check for sessions created under other roles.
3. Rotate exposed database passwords, application secrets and SSH keys from a trusted environment. Remove old trust on every destination. Review command output and logs for additional exposures.
4. Rebuild affected hosts from trusted images, verify shared storage integrity and restore only validated data. Repeat the access checks above before reopening traffic. Confirm that old credentials fail and alerts reach the on-call team.

**Suggested review schedule** — run the release checks after application, IAM or network changes. Quarterly, use synthetic data to rehearse a denied command, alert delivery, credential revocation and restoration from backup. Track each exception with an owner, compensating control and expiry date.
