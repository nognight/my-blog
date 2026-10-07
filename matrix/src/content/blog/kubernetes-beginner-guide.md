---
title: 'Kubernetes for Beginners: Deploy Your First App'
pubDate: '2026-10-07'
description: 'Learn Kubernetes basics with a local Minikube cluster: understand Pods, Deployments, and Services, deploy Nginx, scale it, and troubleshoot common problems.'
heroImage: '../../assets/blog-placeholder-3.jpg'
tags:
  - kubernetes
  - beginners
  - devops
---

You have an application running in a container. How do you keep it running, create more copies, and release changes? Kubernetes helps manage those tasks.

This guide takes you from the main ideas to a web server running on your own computer. You need a terminal, a text editor, and a basic understanding of containers. All commands assume you are working on the local practice cluster created below.

## 1. What is Kubernetes?

Kubernetes is an open-source system for managing containerized applications. Its nickname, **K8s**, replaces the eight letters between “K” and “s” with the number 8.

A container image packages an application and its runtime dependencies. Kubernetes runs containers across a group of machines called a **cluster**. You describe the desired state, such as “run two copies of this application,” and Kubernetes works to maintain it.

It can help deploy applications, replace failed workloads, scale replicas, and roll out updates. You still need to write your application and build its container image. The official [Kubernetes Basics tutorial](https://kubernetes.io/docs/tutorials/kubernetes-basics/) introduces this workflow.

## 2. Learn the core vocabulary

| Term | Meaning |
| --- | --- |
| Cluster | The machines and components that run your Kubernetes workloads. |
| Node | A machine, physical or virtual, that participates in the cluster. |
| Control plane | The components that manage cluster state and scheduling. |
| Pod | The smallest deployable unit: one or more containers sharing networking and storage resources. |
| Deployment | A resource that manages replicas and updates for an application. |
| Service | A stable network entry point for reaching a set of Pods. |
| Namespace | A way to group resources within a cluster. |
| kubectl | The command-line tool used to communicate with the Kubernetes API. |

For this lesson, each Pod runs one Nginx web server. A Deployment manages the Pods, and a Service identifies them through matching labels.

## 3. Create a local cluster

Install [Minikube](https://minikube.sigs.k8s.io/docs/start/) and [kubectl](https://kubernetes.io/docs/tasks/tools/) using the instructions for your operating system. Minikube needs a supported container or virtual machine driver; this example uses Docker, so install it and ensure its engine is running first.

Check your tools and create a dedicated practice cluster:

```sh
docker info
minikube version
kubectl version --client
minikube start --profile=k8s-beginner --driver=docker
kubectl config use-context k8s-beginner
kubectl config current-context
kubectl get nodes
```

The current context should be `k8s-beginner`, and the node should eventually show `Ready`. A context tells kubectl which cluster and credentials to use. Check it before changing resources, especially if you also use work clusters.

Create a namespace for the tutorial:

```sh
kubectl create namespace k8s-demo
```

The remaining kubectl commands include `-n k8s-demo` so their resources stay together.

## 4. Describe your app in YAML

Create a file named `web.yaml`:

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: beginner-web
spec:
  replicas: 2
  selector:
    matchLabels:
      app: beginner-web
  template:
    metadata:
      labels:
        app: beginner-web
    spec:
      containers:
        - name: nginx
          image: nginx:1.28.0
          ports:
            - containerPort: 80
---
apiVersion: v1
kind: Service
metadata:
  name: beginner-web
spec:
  selector:
    app: beginner-web
  ports:
    - port: 80
      targetPort: 80
  type: ClusterIP
```

YAML uses indentation to represent structure. Use spaces rather than tabs. The `---` separates two resource definitions.

The Deployment requests two replicas. Its `template` describes each Pod, including the container image and label. The Deployment selector must match the template's labels. A versioned image tag makes the example explicit; it is a learning snapshot rather than a promise of the latest release. See the [Deployment documentation](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/) for these fields.

The Service selects Pods labeled `app: beginner-web`. It accepts traffic on port 80 and sends it to port 80 on those Pods. `ClusterIP` provides access inside the cluster; it does not publish a website to the internet. Declaring `containerPort` alone does not expose an application. Read the [Service documentation](https://kubernetes.io/docs/concepts/services-networking/service/) for networking details.

## 5. Deploy and inspect it

From the directory containing `web.yaml`, run:

```sh
kubectl apply -n k8s-demo -f web.yaml
kubectl rollout status -n k8s-demo deployment/beginner-web --timeout=120s
kubectl get -n k8s-demo deployments,pods,services
```

`apply` creates the resources or updates existing ones from the file. After the rollout completes, expect the Deployment to show `2/2` ready replicas and two Pods to show `Running`. Pod names include generated suffixes, so yours will differ.

An initial `ContainerCreating` status is normal while Kubernetes starts the containers. If the rollout times out, use the troubleshooting commands below.

## 6. Open the web server

Forward a local port to a Pod selected through the Service:

```sh
kubectl port-forward -n k8s-demo service/beginner-web 8080:80
```

Keep that terminal running, then open [http://localhost:8080](http://localhost:8080) in your browser. You should see the Nginx welcome page. Alternatively, run `curl http://localhost:8080` in another terminal.

Here, `8080:80` means local port 8080 forwards to the application's port 80. This temporary connection goes to a selected Pod; it does not exercise the Service's normal load balancing. If that Pod disappears, restart the command. Press Ctrl+C to stop forwarding. The official [port-forwarding guide](https://kubernetes.io/docs/tasks/access-application-cluster/port-forward-access-application-cluster/) explains this mechanism.

## 7. Scale the application

Change `replicas: 2` to `replicas: 3` in `web.yaml`, then apply it again:

```sh
kubectl apply -n k8s-demo -f web.yaml
kubectl rollout status -n k8s-demo deployment/beginner-web --timeout=120s
kubectl get -n k8s-demo pods -l app=beginner-web
```

You should now see three Pods. Keeping this change in YAML makes the file reflect your desired state. More replicas create more application instances, but useful capacity still depends on available resources and your application's design.

Try deleting one Pod using a name from that output:

```sh
kubectl delete pod -n k8s-demo <pod-name>
kubectl get -n k8s-demo pods -l app=beginner-web --watch
```

Replace `<pod-name>` with an actual name; do not type the angle brackets. A replacement should appear because the Deployment's ReplicaSet maintains the requested count. Press Ctrl+C to stop watching. You may briefly see terminating or starting Pods during the transition.

## 8. Troubleshoot common problems

Start with these commands:

```sh
kubectl get -n k8s-demo pods
kubectl describe -n k8s-demo deployment beginner-web
kubectl get -n k8s-demo events --sort-by=.metadata.creationTimestamp
```

For a specific Pod, replace `<pod-name>` in these commands:

```sh
kubectl describe pod -n k8s-demo <pod-name>
kubectl logs -n k8s-demo <pod-name>
```

`describe` shows configuration, status, and events. `logs` shows the container's output. Check the event messages before guessing at a fix.

| Symptom | What to check first |
| --- | --- |
| `ImagePullBackOff` | Image name and tag, registry access, and network connectivity. |
| `Pending` | Scheduling events, available node resources, and node readiness. |
| `CrashLoopBackOff` | Container logs and startup configuration; `kubectl logs --previous` can show output from the previous container instance. |
| kubectl cannot connect | Current context and `minikube status --profile=k8s-beginner`. |
| Local port 8080 is busy | Use `8081:80` for port forwarding and open `http://localhost:8081`. |

## 9. Clean up

Stop port forwarding with Ctrl+C, then delete the tutorial resources:

```sh
kubectl delete -n k8s-demo -f web.yaml
kubectl delete namespace k8s-demo
minikube stop --profile=k8s-beginner
```

Stopping the cluster preserves it for another session. If you want to remove this practice cluster completely, run:

```sh
minikube delete --profile=k8s-beginner
```

## What to learn next

Repeat the exercise until you can explain how the Deployment, Pods, and Service fit together. Then explore readiness probes, CPU and memory requests, ConfigMaps, Secrets, and persistent storage. Those topics help turn a working demo into an application you can operate with confidence.

For practice, scale back to one replica through YAML, deploy another application under a different name, and inspect its events and logs. Continue with the official [Kubernetes tutorials](https://kubernetes.io/docs/tutorials/) when you are ready for updates and more advanced workloads.
